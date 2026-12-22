// 本体：メイク表の画面・1時間ごとに TMS を読む・トレイ・自動更新
const { app, BrowserWindow, Tray, Menu, Notification, dialog, ipcMain, nativeImage, powerMonitor, screen, session } = require("electron");
const path = require("path");
const cfg = require("./config");
const tms = require("./tms");
const updater = require("./updater");
const { Store } = require("./store");
const page = require("./page");
const print = require("./print");
const { readJson, writeJson } = require("./files");
const { bizDay, ymd, outsOn, nextHourly, retryAt, RETRY_MAX, cmpVer } = require("./core");

const asset = (f) => path.join(__dirname, "..", "assets", f);
const FULL_MS = 6 * 3600e3;   // 60日分を読む間隔（ふだんは5日分）
let boot, store, win, admin, tray, icons, quitting = false;

// ---- TMSを読む。同時に1つだけ
let reading = null, stopAuto = false, nextAt = 0, tries = 0;
const badFor = () => store.st.state === "login" || (store.st.state === "fail" && Date.now() - (store.st.okAt || 0) > 3 * 3600e3); // 一時的な失敗では知らせない
const begin = (p) => { const q = reading = p.finally(() => { if (reading === q) reading = null; push(); }); return q; };

// 自動（1時間ごと・ログインしたあと）。読んでいる途中なら、その結果を待つ
function autoRead() {
  if (reading) return reading;
  const n = Date.now() - (store.st.fullAt || 0) > FULL_MS ? 60 : 5; // ふだんは5日分。6時間に1回は60日分
  stopAuto = false;
  return begin(doRead(bizDay(Date.now()), n, { auto: true, wins: n > 10 ? 3 : 1, stop: () => stopAuto }));
}
// ページの「データ更新」。自動で読んでいる途中なら、そちらを止めて先に読む
async function manualRead(from, days) {
  while (reading) { stopAuto = true; await reading; }
  const base = bizDay(Date.now()), n = Math.max(1, Math.min(62, Math.round(days) || 1));
  return begin(doRead(typeof from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(from) && from > base ? from : base, n, { wins: 5, prog: (i, m) => send("prog", i, m) }));
}
async function doRead(base, n, opt) {
  const r = await tms.readTms(base, n, opt);
  const s = r.ok ? (r.miss ? "fail" : "ok") : r.error === "login" ? "login" : "fail";
  if (r.ok) store.saveDays(r.days);
  if (!r.stopped) store.addLog({ k: "read", s, n: r.ok ? r.days.length : 0, auto: !!opt.auto, ...(r.ok ? { rows: r.days.reduce((a, x) => a + x.rows.length, 0) } : {}), ...(s === "fail" ? { e: r.error } : {}) });
  const was = badFor(), now = Date.now(), wasState = store.st.state;
  store.setStatus({ state: s, at: now, ...(s === "ok" ? { okAt: now } : {}), ...(s === "ok" && n >= 60 && !r.stopped ? { fullAt: now } : {}) });
  if (s === "ok" && wasState === "login") store.addLog({ k: "login" });
  if (s === "fail" && tries < RETRY_MAX) { tries++; nextAt = Math.min(retryAt(now), nextHourly(now)); } else { tries = 0; nextAt = nextHourly(now); }
  await tms.keepLogin().catch(() => {});
  send("new");
  if (badFor() && !was) notify(s === "login" ? "TMSのログインが切れています" : "TMSを読めていません", "OUT数が更新されていません。");
  return { s, days: r.ok ? r.days.map((x) => ({ d: x.d, ok: true, rows: store.days[x.d].rows })) : [], error: r.error };
}
const login = () => tms.openLogin(bizDay(Date.now()), async () => { if (reading) await reading; return (await autoRead()).s === "ok"; });
let note = null;
function notify(title, body) {
  if (!Notification.isSupported()) return;
  if (note) note.close();
  note = new Notification({ title, body, icon: asset("icon.png"), timeoutType: "never" });
  note.on("click", showWin);
  note.show();
}

// ---- 更新
const up = { phase: "idle", version: null, err: null }; // idle / checking / ready / installing / error
let pending = null, checkedAt = 0;
function setUp(p) { Object.assign(up, p); push(); }
async function checkUpdate(manual) {
  if (!updater.canUpdate() || up.phase === "checking" || up.phase === "installing" || pending) return;
  checkedAt = Date.now(); setUp({ phase: "checking", err: null });
  try {
    // 戻した版（skip）は自動では入れ直さない。手で押したときは入れる
    pending = await updater.fetchLatest((v) => manual || !boot.st.skip || cmpVer(v, boot.st.skip) > 0);
    setUp({ phase: pending ? "ready" : "idle", version: pending && pending.version });
  } catch (e) { setUp({ phase: "error", err: String(e.message || e).slice(0, 200) }); }
}
// 誰も使っていないときだけ入れ替える
const idle = () => !reading && !tms.loginOpen() && powerMonitor.getSystemIdleTime() >= cfg.idleSec;
function install(next, k) {
  boot.save({ show: win.isVisible() && !win.isMinimized() }); // 出していた画面は、更新のあとも出す
  session.defaultSession.flushStorageData();
  store.addLog({ k, from: app.getVersion(), to: next.version });
  setUp({ phase: "installing", version: next.version });
  quitting = true;
  next.install();
}
async function rollback() {
  const v = boot.previous();
  if (!v || !updater.canUpdate() || up.phase === "installing") return;
  setUp({ phase: "installing", version: v, err: null });
  try {
    const next = await updater.fetchVersion(v);
    boot.save({ skip: app.getVersion() });
    install(next, "rollback");
  } catch (e) { setUp({ phase: "error", err: String(e.message || e).slice(0, 200) }); }
}

// ---- 30秒ごとに見る（スリープから戻ったときや時計が変わったときも、これで追いつく）
function tick() {
  if (Date.now() >= nextAt && !reading && !tms.loginOpen()) autoRead();
  if (Date.now() - checkedAt >= cfg.updateEveryMs) checkUpdate(false);
  if (pending && up.phase === "ready" && idle()) install(pending, "update");
}

// ---- 画面
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };
const state = () => ({ st: store.st, nextAt, log: store.log.slice(-300), version: app.getVersion(), up, previous: boot.previous(), canUpdate: updater.canUpdate() });
function push() {
  if (admin) admin.webContents.send("state", state());
  if (!tray) return;
  const o = outsOn(store.days, ymd(new Date())), bad = badFor();
  tray.setImage(bad ? icons.bad : icons.ok);
  tray.setToolTip(bad ? "TMSを読めていません" : "メイク表" + (o ? "　今日のOUT " + o.n + "室" : ""));
}
function showWin() { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function openAdmin() {
  if (admin) { admin.focus(); return; }
  admin = new BrowserWindow({ parent: win, width: 560, height: 700, title: "管理", autoHideMenuBar: true, minimizable: false, backgroundColor: "#F2F2EF",
    webPreferences: { preload: path.join(__dirname, "ui", "preload.js"), sandbox: true, contextIsolation: true } });
  admin.removeMenu();
  admin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  admin.on("closed", () => { admin = null; });
  admin.loadURL(page.ORIGIN + "/ui/admin.html");
}
function openWin() {
  const b = readJson("window.json", { width: 1280, height: 860 }), a = screen.getPrimaryDisplay().workArea;
  const seen = b.x != null && screen.getAllDisplays().some(({ workArea: w }) => b.x < w.x + w.width - 80 && b.x + b.width > w.x + 80 && b.y >= w.y - 10 && b.y < w.y + w.height - 80); // 前の画面がもうないときは真ん中に出す
  win = new BrowserWindow({ width: Math.min(b.width, a.width), height: Math.min(b.height, a.height), ...(seen ? { x: b.x, y: b.y } : {}), minWidth: 380, minHeight: 480, show: false, autoHideMenuBar: true, backgroundColor: "#F2F2EF", icon: asset("icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, additionalArguments: ["--app-version=" + app.getVersion()] } });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(({ url }) => { if (tms.isTms(url)) login(); return { action: "deny" }; }); // 「TMSを開く」
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(page.ORIGIN + "/")) e.preventDefault(); });
  win.webContents.on("render-process-gone", () => { if (!quitting) win.reload(); });
  win.webContents.on("before-input-event", (e, k) => { // メニューを消したので、よく使うキーだけ残す
    if (k.type !== "keyDown") return;
    const wc = win.webContents, z = { "+": 0.5, ";": 0.5, "=": 0.5, "-": -0.5 }[k.key];
    if (k.key === "F5" || (k.control && k.key.toLowerCase() === "r")) { e.preventDefault(); wc.reload(); }
    else if (k.control && z) { e.preventDefault(); wc.setZoomLevel(wc.getZoomLevel() + z); }
    else if (k.control && k.key === "0") { e.preventDefault(); wc.setZoomLevel(0); }
  });
  win.on("close", (e) => {
    writeJson("window.json", { ...win.getNormalBounds(), max: win.isMaximized() });
    if (quitting) return;
    e.preventDefault(); win.hide(); // ×で閉じても動き続ける
    if (admin) admin.close();
    win.webContents.reload(); // 次に開いたとき、出していた隠しタブは隠れている（Chromeで閉じて開き直したのと同じ）
  });
  if (b.max) win.once("show", () => win.maximize());
  return win.loadURL(page.ORIGIN + "/");
}

const acts = {
  login,
  logout: async () => { while (reading) { stopAuto = true; await reading; } await tms.logout(); store.addLog({ k: "logout" }); store.setStatus({ state: "login", at: Date.now() }); send("new"); push(); },
  update: async () => { await checkUpdate(true); if (pending) install(pending, "update"); },
  rollback,
  quit: () => { quitting = true; app.quit(); }
};
function wire() {
  const mine = (e) => win && e.sender === win.webContents;
  ipcMain.handle("get", () => state());
  ipcMain.handle("act", (e, name) => { if (Object.hasOwn(acts, name)) return acts[name](); });
  ipcMain.on("admin", openAdmin);
  ipcMain.on("say", (e, msg, ask) => {
    const i = dialog.showMessageBoxSync(win, { type: ask ? "question" : "info", title: "メイク表", message: msg, noLink: true, buttons: ask ? ["OK", "キャンセル"] : ["OK"], defaultId: 0, cancelId: ask ? 1 : 0 });
    e.returnValue = i === 0; win.focus();
  });
  ipcMain.on("print", (e, html) => { if (mine(e)) print.open(win, html, (x) => dialog.showMessageBox(win, { type: "error", message: "印刷の準備ができませんでした。", detail: String(x.message || x) })); });
  // ここから下は tms-ext/background.js・content.js と同じ形で返す
  ipcMain.handle("tms-read", async (e, from, days) => {
    const r = await manualRead(from, days);
    if (r.s === "login") login();
    if (!r.days.length) return { ok: false, error: r.error };
    const o = [], s = [], u = [];
    for (const x of r.days[0].rows) { const q = x.n.split("/").map(Number); if (!q[0] || !q[1]) continue; if (x.r) (q[0] === q[1] ? o : s).push(x.r); else u.push(x.t + " " + x.n); }
    return { ok: true, data: { d: r.days[0].d, o, s, u, days: r.days, v: 2 } };
  });
  ipcMain.handle("tms-store", (e, since) => ({
    days: Object.fromEntries(Object.entries(store.days).filter(([, x]) => x.at > since)), st: store.st,
    log: store.log.filter((x) => x.k === "read" && x.t > Date.now() - 7 * 864e5).map((x) => ({ t: x.t, s: x.s, n: x.n, a: x.auto ? 1 : 0 }))
  }));
  ipcMain.on("tms-auto", () => { if (!tms.loginOpen()) autoRead(); });
}

async function run(b) {
  boot = b;
  store = new Store();
  if (boot.st.crash && boot.st.crash.t !== store.st.crashT) { store.addLog({ k: "crash", e: boot.st.crash.err.split("\n")[0], v: boot.st.crash.version }); store.setStatus({ crashT: boot.st.crash.t }); }
  if (boot.st.rescued) { store.addLog({ k: "rescue", from: boot.st.rescued.from, to: boot.st.rescued.to }); boot.save({ rescued: null }); }
  tms.setup();

  page.serve(); print.setup(); wire();
  app.on("before-quit", () => { quitting = true; session.defaultSession.flushStorageData(); });
  app.on("second-instance", (e, argv) => { if (!argv.includes("--hidden")) showWin(); });

  const img = (f) => nativeImage.createFromPath(asset(f)).resize({ width: 32, height: 32, quality: "best" });
  icons = { ok: img("tray.png"), bad: img("tray-bad.png") };
  tray = new Tray(icons.ok);
  tray.on("click", showWin);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: "開く", click: showWin }, { label: "TMSを読む", click: () => { if (!tms.loginOpen()) autoRead(); } }]));

  await openWin();
  // 自動起動・自動更新のあとは、（画面を出していなかったなら）トレイだけで動く
  if (boot.st.show || (!process.argv.includes("--hidden") && !process.argv.includes("--updated"))) showWin();
  boot.save({ show: false });
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });

  nextAt = Date.now() - (store.st.okAt || 0) > 3600e3 ? Date.now() + 5e3 : nextHourly(Date.now());
  checkedAt = Date.now() - cfg.updateEveryMs + cfg.updateFirstMs;
  setInterval(tick, Math.min(30e3, cfg.updateFirstMs));
  setTimeout(tick, 6e3);
  push();
}
module.exports = { start: run };
