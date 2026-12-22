// 常駐の本体：1時間ごとに TMS を読む・画面とトレイ・自動更新
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, nativeImage, powerMonitor } = require("electron");
const path = require("path");
const cfg = require("./config");
const tms = require("./tms");
const updater = require("./updater");
const { Store } = require("./store");
const { addDays, bizDay, ymd, outsOn, nextHourly, retryAt, RETRY_MAX, cmpVer } = require("./core");

const asset = (f) => path.join(__dirname, "..", "assets", f);
const FULL_MS = 6 * 3600e3;   // 60日分を読む間隔（ふだんは5日分）
const SHOW_DAYS = 14;
let boot, store, win, tray, icons, quitting = false;

// ---- TMSを読む
let reading = null, prog = null, nextAt = 0, tries = 0;
const badFor = () => store.st.state === "login" || (store.st.state === "fail" && Date.now() - (store.st.okAt || 0) > 3 * 3600e3); // 一時的な失敗では知らせない

function read(auto) { // 同時に1つだけ。読んでいる途中なら、その結果を待つ
  if (!reading) reading = doRead(auto).finally(() => { reading = null; prog = null; push(); });
  return reading;
}
async function doRead(auto) {
  prog = { i: 0, n: 0 }; push();
  const t0 = Date.now(), n = t0 - (store.st.fullAt || 0) > FULL_MS ? 60 : 5;
  const r = await tms.readTms(bizDay(t0), n, (i, m) => { prog = { i, n: m }; push(); });
  const s = r.ok ? (r.miss ? "fail" : "ok") : r.error === "login" ? "login" : "fail";
  if (r.ok) store.saveDays(r.days);
  store.addLog({ k: "read", s, n: r.ok ? r.days.length : 0, auto: !!auto, ...(s === "fail" ? { e: r.error } : {}) });
  const was = badFor(), now = Date.now(), wasState = store.st.state;
  store.setStatus({ state: s, at: now, ...(s === "ok" ? { okAt: now } : {}), ...(s === "ok" && n === 60 ? { fullAt: now } : {}) });
  if (s === "ok" && wasState === "login") store.addLog({ k: "login" });
  if (s === "fail" && tries < RETRY_MAX) { tries++; nextAt = Math.min(retryAt(now), nextHourly(now)); } else { tries = 0; nextAt = nextHourly(now); }
  await tms.flush().catch(() => {});
  if (badFor() && !was) notify(s === "login" ? "TMSのログインが切れています" : "TMSを読めていません", "OUT数が更新されていません。");
  return s;
}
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
  if (Date.now() >= nextAt && !reading && !tms.loginOpen()) read(true);
  if (Date.now() - checkedAt >= cfg.updateEveryMs) checkUpdate(false);
  if (pending && up.phase === "ready" && idle()) install(pending, "update");
}

// ---- 画面
function state() {
  const today = ymd(new Date()), days = [];
  for (let i = 0; i < SHOW_DAYS; i++) { const d = addDays(today, i); days.push({ d, o: outsOn(store.days, d) }); }
  return { today, days, st: store.st, prog, nextAt, bad: badFor(), log: store.log.slice(-300), version: app.getVersion(), up,
    previous: boot.previous(), canUpdate: updater.canUpdate() };
}
function push() {
  if (win && !win.isDestroyed()) win.webContents.send("state", state());
  if (!tray) return;
  const o = outsOn(store.days, ymd(new Date())), bad = badFor();
  tray.setImage(bad ? icons.bad : icons.ok);
  tray.setToolTip(bad ? "TMSを読めていません" : "今日のOUT " + (o ? o.n + "室" : "データなし"));
}
function showWin() { win.show(); win.focus(); push(); }

const acts = {
  read: () => { if (!tms.loginOpen()) read(false); },
  login: () => tms.openLogin(bizDay(Date.now()), async () => { if (reading) await reading; return (await read(false)) !== "login"; }),
  logout: async () => { if (reading) await reading; await tms.logout(); store.addLog({ k: "logout" }); store.setStatus({ state: "login", at: Date.now() }); push(); },
  update: async () => { await checkUpdate(true); if (pending) install(pending, "update"); },
  rollback,
  quit: () => { quitting = true; app.quit(); }
};

async function start(b) {
  boot = b;
  store = new Store();
  if (boot.st.crash && boot.st.crash.t !== store.st.crashT) { store.addLog({ k: "crash", e: boot.st.crash.err.split("\n")[0], v: boot.st.crash.version }); store.setStatus({ crashT: boot.st.crash.t }); }
  if (boot.st.rescued) { store.addLog({ k: "rescue", from: boot.st.rescued.from, to: boot.st.rescued.to }); boot.save({ rescued: null }); }
  tms.setup();

  win = new BrowserWindow({ width: 520, height: 780, minWidth: 380, minHeight: 480, show: false, autoHideMenuBar: true, backgroundColor: "#F2F2EF", icon: asset("icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.removeMenu();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("render-process-gone", () => { if (!quitting) win.reload(); });
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } }); // ×で閉じても動き続ける
  win.on("hide", () => win.webContents.send("hidden"));
  app.on("before-quit", () => { quitting = true; });
  app.on("second-instance", (e, argv) => { if (!argv.includes("--hidden")) showWin(); });

  ipcMain.handle("get", () => state());
  ipcMain.handle("act", (e, name) => { if (Object.hasOwn(acts, name)) return acts[name](); });

  const img = (f) => nativeImage.createFromPath(asset(f)).resize({ width: 32, height: 32, quality: "best" });
  icons = { ok: img("tray.png"), bad: img("tray-bad.png") };
  tray = new Tray(icons.ok);
  tray.on("click", showWin);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: "開く", click: showWin }, { label: "データ更新", click: acts.read }]));

  await win.loadFile(path.join(__dirname, "ui", "index.html"));
  // 自動起動・自動更新のあとは、画面を出さずにトレイで動く
  if (!process.argv.includes("--hidden") && !process.argv.includes("--updated")) showWin();
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ["--hidden"] });

  nextAt = Date.now() - (store.st.okAt || 0) > 3600e3 ? Date.now() + 5e3 : nextHourly(Date.now());
  checkedAt = Date.now() - cfg.updateEveryMs + cfg.updateFirstMs;
  setInterval(tick, Math.min(30e3, cfg.updateFirstMs));
  setTimeout(tick, 6e3);
  push();
}
module.exports = { start };
