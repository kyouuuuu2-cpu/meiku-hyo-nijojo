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
}
// 期限のない cookie はプログラムを閉じると消え、更新のたびにログインし直しになる。TMSの分だけ30日残す
// （ファイルの中では暗号化される：package.json の enableCookieEncryption）。
// 読んでいる途中に書くと、TMSが入れ替えた新しい値を古い値で上書きしかねないので、読み終わったときだけ書く
async function keepLogin() {
  const jar = session.fromPartition(PART).cookies, t = new URL(cfg.tms);
  for (const c of await jar.get({ url: cfg.tms })) {
    if (!c.session) continue;
    await jar.set({
      url: t.protocol + "//" + c.domain.replace(/^\./, "") + c.path, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
      sameSite: c.sameSite, ...(c.hostOnly ? {} : { domain: c.domain }), expirationDate: Date.now() / 1000 + 30 * 86400
    }).catch(() => {});
  }
  await jar.flushStore();
}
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
  w.webContents.setWindowOpenHandler(({ url }) => { if (isTms(url)) w.loadURL(url).catch(() => {}); return { action: "deny" }; });
  w.webContents.on("will-prevent-unload", (e) => e.preventDefault()); // 「このページを離れますか」で止まらない
  w.webContents.on("did-navigate", (e, url, code) => { w.httpCode = code; });
  w.on("closed", () => readers.delete(id));
  return w;
}
async function load(w, url) {
  const wc = w.webContents, from = wc.getURL();
  try { await timeout(wc.loadURL(url, isTms(from) ? { httpReferrer: from } : {}), LOAD_MS, "TMSの読み込みが終わりません"); } catch (e) {
    if (e.code !== "ERR_ABORTED") { if (!w.isDestroyed()) wc.stop(); throw e; }
    // ページが自分で別のページに移った（ログイン画面など）。移った先の読み込みを待つ
    if (wc.isLoading()) await timeout(new Promise((r) => wc.once("did-stop-loading", r)), LOAD_MS, "TMSの読み込みが終わりません");
  }
}
// ログインしたばかりだと、予約検索の住所を開いてもトップページに戻される（2026-12-22 四条堀川で確認）。
// 人がするのと同じようにトップページの「BOOKING SEARCH」を押して予約検索に入ってから、もう一度その日を開く
async function enterSearch(w, d) {
  const wc = w.webContents, u = new URL(wc.getURL());
  if (!isTms(u.href) || isLogin(u.href) || u.pathname.startsWith("/rsv/sch")) return;
  const moved = new Promise((r) => { wc.once("did-navigate", r); });
  const hit = await wc.executeJavaScript(`(() => {
    const t = (e) => (e.value || e.textContent || "").replace(/\\s+/g, " ").trim().toUpperCase();
    const b = [...document.querySelectorAll("a,button,input[type=button],input[type=submit],div,span,li,p")].filter((e) => t(e) === "BOOKING SEARCH").pop(); // いちばん内側
    if (b) b.click();
    return !!b;
  })()`, true);
  w.via = hit ? "BOOKING SEARCHを押した" : "BOOKING SEARCHなし";
  if (!hit) return;
  await timeout(moved, 15e3, "").catch(() => {});
  if (wc.isLoading()) await timeout(new Promise((r) => wc.once("did-stop-loading", r)), LOAD_MS, "TMSの読み込みが終わりません");
  w.via += "→" + new URL(wc.getURL()).pathname;
  await load(w, listUrl(d));
}
// 失敗の記録に付ける、画面の様子（お客様の情報が入らないように、場所と数だけ）
async function where(w) {
  try {
    const p = await timeout(w.webContents.executeJavaScript(`({ p: location.pathname, j: !!window.jQuery, r: !!document.querySelector("#status_resv"), c: !!document.querySelector("#status_cin"), n: document.querySelectorAll("tr.search_res_list").length, t: document.title.slice(0, 40) })`), 5000, "");
    return `HTTP${w.httpCode} ${p.p} jq${+p.j} resv${+p.r} cin${+p.c} 表${p.n}行「${p.t}」${w.via || ""}`;
  } catch (e) { return `HTTP${w.httpCode || "-"}`; }
}
async function readDay(w, d) {
  let r = { ok: false, error: "fail" };
  for (let k = 0; k < 2 && !r.ok; k++) { // 失敗したら1回だけやり直す
    try {
      await load(w, listUrl(d));
      await enterSearch(w, d);
      r = await timeout(w.webContents.executeJavaScript(`(${readInPage})(${JSON.stringify(d)})`), READ_MS, "TMSの表を読み終わりません");
    } catch (e) { r = { ok: false, error: e.code || String(e && e.message || e) }; }
    if (r.error === "login") break;
    if (r.ok && r.d && r.d !== d) r = { ok: false, error: "TMSの日付が変わりません（" + r.d + "）" };
    if (!r.ok) r.error += "　" + await where(w);
  }
  return r;
}

// base の一覧から n 日分を読む。{ok:true, days:[{d,rows}], miss:読めなかった日数, error} か {ok:false, error}
// ログインが切れていたら error は "login"。stop() が true になったら、そこまでで終える
async function readTms(base, n, { prog = () => {}, wins: want = 1, stop = () => false } = {}) {
  const wins = [];
  try {
    wins.push(newReader());
    const first = await readDay(wins[0], base);
    if (!first.ok) return { ok: false, error: first.error };
    const days = [{ d: base, rows: first.rows }];
    let done = 1, next = 1, error = "";
    prog(done, n);
    while (wins.length < Math.min(want, n - 1)) wins.push(newReader());
    await Promise.all(wins.map(async (w) => {
      while (next < n && error !== "login" && !stop()) {
        const d = addDays(base, next++), r = await readDay(w, d);
        if (r.ok) days.push({ d, rows: r.rows }); else error = r.error;
        prog(++done, n);
      }
    }));
    if (error === "login") return { ok: false, error };
    return { ok: true, days: days.sort((a, b) => (a.d < b.d ? -1 : 1)), miss: done - days.length, stopped: done < n, error };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  } finally {
    for (const w of wins) if (!w.isDestroyed()) w.destroy();
  }
}

// ログイン画面。/lgn から出たら tryRead を呼び、本当に読めたら閉じる。読めないうちは開けておく（ログインのあとに店を選ぶ画面などが続くかもしれない）。本人が閉じたときも、もう一度読んでみる
let loginWin = null;
function openLogin(d, tryRead) {
  if (loginWin) { loginWin.show(); loginWin.focus(); return; }
  const w = loginWin = new BrowserWindow({ width: 1100, height: 800, title: "TMS", autoHideMenuBar: true,
    webPreferences: { partition: PART, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  w.removeMenu();
  let busy = false, again = false, done = false, t = null;
  const check = async () => {
    if (busy) { again = true; return; } // 読んでいる間に画面が進んだ（ログインのあとの店の選択など）→ 終わったらもう一度
    if (done || w.isDestroyed()) return;
    const url = w.webContents.getURL();
    if (!isTms(url) || isLogin(url)) return;
    busy = true; again = false;
    try { done = await tryRead(); } finally { busy = false; }
    if (done && !w.isDestroyed()) w.close(); else if (again) soon();
  };
  // 画面の移り方（ふつうのリンク・画面の中だけの切り替え）によらず気づくように、どの知らせでも見る
  const soon = () => { clearTimeout(t); t = setTimeout(check, 1000); };
  for (const ev of ["did-finish-load", "did-stop-loading", "did-navigate", "did-navigate-in-page"]) w.webContents.on(ev, soon);
  w.on("closed", () => { clearTimeout(t); loginWin = null; if (!done && !busy) tryRead(); });
  // ログインの途中で別の窓を開く作りでも、同じ窓で続ける
  w.webContents.setWindowOpenHandler(({ url }) => { if (isTms(url)) w.loadURL(url).catch(() => {}); return { action: "deny" }; });
  w.loadURL(listUrl(d)).catch(() => {}); // つながらないときは Chromium のエラー画面のまま（閉じるのは本人）
}
const loginOpen = () => !!loginWin;

module.exports = { setup, isTms, keepLogin, logout, readTms, openLogin, loginOpen };
