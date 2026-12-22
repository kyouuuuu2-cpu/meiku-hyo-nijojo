// TMSの予約検索を、見えないウィンドウで開いて読む。画面に出ている表だけを読み、API は呼ばない。
// ログインは本人がログイン画面でする。ID・パスワードには触らない
const { BrowserWindow, session } = require("electron");
const cfg = require("./config");
const readInPage = require("./read-in-page");
const { addDays } = require("./core");

const PART = "persist:tms", LOAD_MS = 40e3, READ_MS = 90e3;
const listUrl = (d) => cfg.tms + "/rsv/sch/?date=" + d + "&type=STAY";
const isTms = (url) => { try { return new URL(url).origin === new URL(cfg.tms).origin; } catch (e) { return false; } };
const isLogin = (url) => isTms(url) && new URL(url).pathname.startsWith("/lgn");
const readers = new Set(); // 読むためのウィンドウの webContents.id

function setup() {
  const ses = session.fromPartition(PART);
  // 読むためのウィンドウだけ、画像・フォント・動画を読み込まない（表を読むのに要らない）
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: readers.has(d.webContentsId) && ["image", "font", "media"].includes(d.resourceType) }));
  ses.setPermissionRequestHandler((wc, p, cb) => cb(false));
  // 期限のない cookie はプログラムを閉じると消え、更新のたびにログインし直しになる。TMSの分だけ30日残す
  // （ファイルの中では暗号化される：package.json の enableCookieEncryption）
  ses.cookies.on("changed", (e, c, cause, removed) => {
    if (removed || !c.session) return;
    const host = c.domain.replace(/^\./, ""), t = new URL(cfg.tms);
    if (t.hostname !== host && !t.hostname.endsWith("." + host)) return;
    ses.cookies.set({
      url: t.protocol + "//" + host + c.path, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
      sameSite: c.sameSite, ...(c.hostOnly ? {} : { domain: c.domain }), expirationDate: Date.now() / 1000 + 30 * 86400
    }).catch(() => {});
  });
}
const flush = () => session.fromPartition(PART).cookies.flushStore();
const logout = () => session.fromPartition(PART).clearStorageData();

function timeout(p, ms, msg) {
  let t;
  return Promise.race([p, new Promise((ok, ng) => { t = setTimeout(() => ng(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
}
function newReader() {
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, skipTaskbar: true,
    webPreferences: { partition: PART, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const id = w.webContents.id;
  readers.add(id);
  w.webContents.setAudioMuted(true);
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-prevent-unload", (e) => e.preventDefault()); // 「このページを離れますか」で止まらない
  w.on("closed", () => readers.delete(id));
  return w;
}
async function load(w, url) {
  const wc = w.webContents;
  try { await timeout(wc.loadURL(url), LOAD_MS, "TMSの読み込みが終わりません"); } catch (e) {
    if (e.code !== "ERR_ABORTED") { if (!w.isDestroyed()) wc.stop(); throw e; }
    // ページが自分で別のページに移った（ログイン画面など）。移った先の読み込みを待つ
    if (wc.isLoading()) await timeout(new Promise((r) => wc.once("did-stop-loading", r)), LOAD_MS, "TMSの読み込みが終わりません");
  }
}
async function readDay(w, d) {
  let r = { ok: false, error: "fail" };
  for (let k = 0; k < 2 && !r.ok; k++) { // 失敗したら1回だけやり直す
    try {
      await load(w, listUrl(d));
      r = await timeout(w.webContents.executeJavaScript(`(${readInPage})(${JSON.stringify(d)})`), READ_MS, "TMSの表を読み終わりません");
    } catch (e) { r = { ok: false, error: e.code || String(e && e.message || e) }; }
    if (r.error === "login") break;
    if (r.ok && r.d && r.d !== d) r = { ok: false, error: "TMSの日付が変わりません" };
  }
  return r;
}

// base の一覧から n 日分を読む。{ok:true, days:[{d,rows}], miss:読めなかった日数, error} か {ok:false, error}
// ログインが切れていたら error は "login"
async function readTms(base, n, prog = () => {}) {
  const wins = [];
  try {
    wins.push(newReader());
    const first = await readDay(wins[0], base);
    if (!first.ok) return { ok: false, error: first.error };
    const days = [{ d: base, rows: first.rows }];
    let done = 1, next = 1, error = "";
    prog(done, n);
    while (wins.length < (n > 10 ? 3 : 1)) wins.push(newReader());
    await Promise.all(wins.map(async (w) => {
      while (next < n && error !== "login") {
        const d = addDays(base, next++), r = await readDay(w, d);
        if (r.ok) days.push({ d, rows: r.rows }); else error = r.error;
        prog(++done, n);
      }
    }));
    if (error === "login") return { ok: false, error };
    return { ok: true, days: days.sort((a, b) => (a.d < b.d ? -1 : 1)), miss: n - days.length, error };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  } finally {
    for (const w of wins) if (!w.isDestroyed()) w.destroy();
  }
}

// ログイン画面。ログインできたらしい（/lgn から出た）ときに tryRead を呼び、本当に読めたら閉じる
let loginWin = null;
function openLogin(d, tryRead) {
  if (loginWin) { loginWin.show(); loginWin.focus(); return; }
  const w = loginWin = new BrowserWindow({ width: 1100, height: 800, title: "TMS", autoHideMenuBar: true,
    webPreferences: { partition: PART, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  w.on("closed", () => { loginWin = null; });
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  let busy = false;
  w.webContents.on("did-finish-load", async () => {
    const url = w.webContents.getURL();
    if (busy || !isTms(url) || isLogin(url)) return;
    busy = true;
    try { if (await tryRead() && !w.isDestroyed()) w.close(); } finally { busy = false; }
  });
  w.loadURL(listUrl(d)).catch(() => {}); // つながらないときは Chromium のエラー画面のまま（閉じるのは本人）
}
const loginOpen = () => !!loginWin;

module.exports = { setup, flush, logout, readTms, openLogin, loginOpen };
