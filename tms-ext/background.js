// TMSの予約検索ページを開き、画面に出ているRESV・C/INの一覧を読む（客の名前は読まない）
// 今日から n 日分、日付を1日ずつ変えて読む（メイク表・リネン発注・フル清掃・1か月のOUT数で使う）
importScripts("account.js");
const TMS = "https://v4.tms.ninehours.co.jp";
const ymd = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const listUrl = (d) => TMS + "/rsv/sch/?date=" + d + "&type=STAY";

// tabs.update / create のあと、そのタブの読み込み完了を待つ（最大 40 秒）
function waitComplete(tabId) {
  let stop;
  const p = new Promise((ok) => {
    let done = false;
    const fin = () => { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(f); clearTimeout(t); ok(); };
    const f = (id, info, tab) => { if (id === tabId && info.status === "complete" && tab.url && tab.url.startsWith(TMS)) fin(); }; // 前の about:blank の完了をまちがえて拾わない
    const t = setTimeout(fin, 40000);
    chrome.tabs.onUpdated.addListener(f);
    stop = fin;
  });
  p.stop = stop;
  return p;
}
async function go(tabId, url) {
  const w = waitComplete(tabId);
  try { await chrome.tabs.update(tabId, { url }); } catch (e) { w.stop(); throw e; } // タブが閉じられた
  await w;
}

// TMSのページの中で動く関数（画面の表を読むだけ）。部屋番号・何泊目/何泊・部屋タイプだけ
// 最小化したウィンドウでは setTimeout が1秒に1回まで遅くされるので、時間で待たずに
// 「TMSの通信が終わった（jQuery の ajaxStop）」「画面が変わった（MutationObserver）」で次へ進む。setTimeout は保険だけ
async function readInPage(want) {
  const $ = window.jQuery;
  const tick = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  const busy = () => !!($ && $.active > 0);
  const ajaxDone = (ms) => new Promise((r) => {
    if (!busy()) return r();
    let t; const f = () => { clearTimeout(t); $(document).off("ajaxStop", f); r(); };
    $(document).on("ajaxStop", f); t = setTimeout(f, ms);
  });
  const changed = (ms) => { let mo, t, f; const p = new Promise((r) => { f = r; }); const fin = () => { mo.disconnect(); clearTimeout(t); f(); };
    mo = new MutationObserver(fin); mo.observe(document.body, { childList: true, subtree: true, characterData: true }); t = setTimeout(fin, ms); return p; };
  const wt = async () => { await tick(); await ajaxDone(20000); await tick(); };
  const clickWait = async (b) => { const ch = changed(1500); b.click(); await tick(); if (busy()) await ajaxDone(20000); else await ch; await tick(); };
  const waitEl = (sel, ms) => new Promise((r) => {
    if (document.querySelector(sel)) return r();
    let t; const mo = new MutationObserver(() => { if (document.querySelector(sel)) { mo.disconnect(); clearTimeout(t); r(); } });
    mo.observe(document.documentElement, { childList: true, subtree: true }); t = setTimeout(() => { mo.disconnect(); r(); }, ms);
  });
  const rd = () => [...document.querySelectorAll("tr.search_res_list")].map((tr) => {
    const c = [...tr.children].map((x) => x.textContent.trim());
    return {
      r: c.find((x) => /^\d{3}$/.test(x)) || "",
      n: c.find((x) => /^\d+\/\d+$/.test(x)) || "",
      t: ((c.find((x) => /\[.+?\]/.test(x)) || "").match(/\[(.+?)\]/) || [])[1] || ""
    };
  });
  if (location.pathname.indexOf("/lgn") === 0) return { ok: false, error: "login" };
  await waitEl("#status_resv", 10000);
  const b1 = document.querySelector("#status_resv"), b2 = document.querySelector("#status_cin");
  if (!b1 || !b2) return { ok: false, error: "RESV / C/IN が見つかりません（TMSの画面が変わったかもしれません）" };
  await wt();
  await clickWait(b1); const A = rd();
  await clickWait(b2); const B = rd().map((x) => Object.assign(x, { c: 1 })); // c＝チェックイン済み
  const d = ($ && $("input[name='current_date']").val()) || want || "";
  return { ok: true, d, rows: A.concat(B).filter((x) => x.n) };
}

async function readDay(tabId, d) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: readInPage, args: [d] });
  return r && r.result ? r.result : { ok: false, error: "読み取れませんでした" };
}

// 夜勤の日（営業日）：0時〜6時に押したときは前の日の夜勤として扱う
const BIZ_CUTOFF_H = 6;
const bizToday = () => ymd(new Date(Date.now() - BIZ_CUTOFF_H * 3600e3));
const WORKERS = 5; // 同時に読むタブの数

// Windows では windows.create の state:"minimized" が効かないことがある（2026-11-26 ホテルのPCで確認）。
// 作ったあとに windows.update で最小化し直す。少しあとにももう一度（ページを開いたときに戻ることがあるので）。
// ログイン画面を見せるウィンドウ（shown）は最小化しない
const shown = new Set();
async function keepMin(id) {
  for (const ms of [0, 400, 1500, 4000]) {
    if (ms) await new Promise((r) => setTimeout(r, ms));
    if (shown.has(id)) return;
    try {
      const w = await chrome.windows.get(id);
      if (w.state !== "minimized") await chrome.windows.update(id, { state: "minimized" });
    } catch (e) { return; } // もう閉じた
  }
}

// 読むためのタブだけ、TMSの画像・フォント・動画を読み込まない（表を読むのに要らないので速くなる）。
// tabIds を付けたセッションルールなので、ほかのタブ・ふだん開くTMSには効かない
const BLOCK_ID = 1;
async function blockExtras(tabIds) {
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [BLOCK_ID],
      addRules: [{ id: BLOCK_ID, priority: 1, action: { type: "block" },
        condition: { tabIds, requestDomains: ["v4.tms.ninehours.co.jp"], resourceTypes: ["image", "font", "media"] } }]
    });
  } catch (e) {} // うまくいかなくても読み込みは続ける
}
const unblockExtras = () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [BLOCK_ID] }).catch(() => {});

// =====================================================================
// 自動ログイン：本人が設定画面（options.html）で入れたアカウントで、ログイン画面が出たときだけ入り直す。
// 間違ったまま何度も送るとアカウントが止められるかもしれないので、続けて MAX_LOGIN 回だめなら、入れ直すまで送らない
//   "acct" = {fails:続けて失敗した回数, okAt:最後に自動でログインした時刻, err:"reject"|"form", now:ログイン中で試していない}
const MAX_LOGIN = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isLogin = (url) => !!url && url.startsWith(TMS + "/lgn");
const within = (p, ms) => Promise.race([p, sleep(ms).then(() => null)]); // ページの alert などで返ってこないとき

// ログイン画面の中で動く関数。形がはっきりしないとき（欄が多い・見つからない）は何も送らない
async function fillLogin(id, pw, tms) {
  const vis = (e) => e.getClientRects().length > 0 && !e.disabled;
  const pws = () => [...document.querySelectorAll("input[type=password]")].filter(vis);
  if (!pws().length) await new Promise((r) => {
    const mo = new MutationObserver(() => { if (pws().length) fin(); }), t = setTimeout(() => fin(), 10000);
    const fin = () => { mo.disconnect(); clearTimeout(t); r(); };
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
  });
  if (location.origin !== tms || pws().length !== 1) return "form";
  const p = pws()[0], box = p.form || document;
  if (p.form && new URL(p.form.getAttribute("action") || "", location.href).origin !== tms) return "form"; // ほかの住所には送らない
  const texts = [...box.querySelectorAll("input")].filter((e) => vis(e) && !e.readOnly && ["text", "email", "tel", "number"].includes(e.type));
  const named = texts.filter((e) => /user|usr|login|lgn|account|mail|(^|[_-])id$/i.test(e.name + " " + e.id));
  const u = texts.length === 1 ? texts[0] : named.length === 1 ? named[0] : null;
  if (!u || texts.some((e) => e !== u && !e.value)) return "form"; // 店コードなど、ほかにも入れる欄がある
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  for (const [e, v] of [[u, id], [p, pw]]) {
    set.call(e, v);
    e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const say = (e) => (e.value || e.textContent || e.alt || "").replace(/\s+/g, "").toUpperCase();
  const btn = [...box.querySelectorAll("button,input[type=submit],input[type=image]")].find((e) => vis(e) && e.type !== "button" && e.type !== "reset") ||
    [...box.querySelectorAll("button,input[type=button],a,[role=button],[onclick]")].find((e) => vis(e) && /^(LOGIN|SIGNIN|ログイン|ログインする)$/.test(say(e)));
  if (!btn && !p.form) return "form";
  window.alert = () => {}; window.confirm = () => false; // 裏のタブで止まらないように
  setTimeout(() => (btn ? btn.click() : p.form.requestSubmit()), 0); // 先にこの関数を返してから押す
  return "sent";
}

// 開いているタブがログイン画面のとき、保存したアカウントで入る。
// "ok" / "none"（保存していない・止めている） / "form"（画面の形が分からず送っていない） / "reject"（入れなかった）
async function autoLogin(tabId) {
  const m = (await chrome.storage.local.get("acct")).acct;
  if (!m || m.fails >= MAX_LOGIN) return "none";
  const a = await Account.load().catch(() => null);
  if (!a) return "none";
  const note = async (x) => { // 途中で設定画面から消されていたら、書き戻さない
    if ((await chrome.storage.local.get("acct")).acct) await chrome.storage.local.set({ acct: x });
  };
  await note({ ...m, fails: m.fails + 1, err: "reject", now: 0 }); // 送る前に数える（途中で止まっても、数え忘れて何度も送らない）
  const res = await within(chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: fillLogin, args: [a.id, a.pw, TMS] }).catch(() => null), 15000);
  if (res && res[0] && res[0].result === "form") { await note({ ...m, err: "form", now: 0 }); return "form"; }
  let loaded = false, same = 0; // ログイン画面が読み込み直されて、そのまま3秒たったら断られたとみなす
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) break;
    if (t.status === "loading") { loaded = true; same = 0; continue; }
    if (t.url && t.url.startsWith(TMS + "/") && !isLogin(t.url)) { await note({ fails: 0, okAt: Date.now() }); return "ok"; }
    if (++same >= (loaded ? 6 : 30)) break;
  }
  return "reject";
}

// 入ったばかりだと、予約検索の住所を開いてもトップページに戻される（2026-12-22 四条堀川の写真から）。
// 人と同じように「BOOKING SEARCH」を押して予約検索に入ってから、もう一度その日を開く
async function openList(tabId, d) {
  await go(tabId, listUrl(d));
  const u = ((await chrome.tabs.get(tabId)).url || "");
  if (!u.startsWith(TMS + "/") || isLogin(u) || u.startsWith(TMS + "/rsv/sch")) return;
  const w = waitComplete(tabId);
  const res = await within(chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: () => {
    const say = (e) => (e.value || e.textContent || "").replace(/\s+/g, " ").trim().toUpperCase();
    const b = [...document.querySelectorAll("a,button,input[type=button],input[type=submit],div,span,li,p")].filter((e) => say(e) === "BOOKING SEARCH").pop(); // いちばん内側
    if (!b) return false;
    window.open = (url) => { if (url) location.href = url; return window; }; // 新しいタブを出さない
    const link = b.closest("a[target],form[target]"); if (link) link.removeAttribute("target");
    setTimeout(() => b.click(), 0);
    return true;
  } }).catch(() => null), 5000);
  if (!res || !res[0] || !res[0].result) { w.stop(); return; }
  await within(w, 15000); w.stop();
  await go(tabId, listUrl(d));
}

async function readOne(tabId, d) {
  let r = { ok: false };
  for (let k = 0; k < 2 && !r.ok; k++) { // 失敗したら1回だけやり直す
    try { await openList(tabId, d); r = await readDay(tabId, d); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (r.ok && r.d && r.d !== d) r = { ok: false, error: "date" }; // 日付が変わっていない
  }
  return { d, ok: !!r.ok, rows: r.ok ? r.rows : [] };
}

// ページの「データ更新」：手で押したとき。自動の読み取りが動いていたら、そちらを止めて先に読む
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "READ_TMS") return;
  const from = sender.tab && sender.tab.id;
  const prog = (i, n) => { if (from != null) chrome.tabs.sendMessage(from, { type: "TMS_PROGRESS", i, n }).catch(() => {}); };
  const n = Math.max(1, Math.min(62, msg.days || 1));
  // start＝最初に読む一覧の日（ページが指定。なければ今の夜勤の日）。今日より前は読まない
  const base = (typeof msg.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(msg.start) && msg.start > bizToday()) ? msg.start : bizToday();
  oneAtATime(() => readTms(base, n, { prog }), true).then(async (res) => {
    if (!res.ok) { const s = res.error === "login" ? "login" : "fail"; await addLog({ s, n, a: 0 }); await setState(s); reply(res); return; }
    await addLog({ s: "ok", n, a: 0 });
    const days = await saveDays(res.days, n);
    // 互換用（旧メイク表）：初日の o / s / u
    const o = [], st = [], u = [];
    for (const x of days[0].rows) {
      const q = x.n.split("/").map(Number);
      if (!q[0] || !q[1]) continue;
      if (x.r) (q[0] === q[1] ? o : st).push(x.r); else u.push(x.t + " " + x.n);
    }
    reply({ ok: true, data: { d: base, o, s: st, u, days, v: 2 } });
  }).catch((e) => reply({ ok: false, error: String(e && e.message || e) }));
  return true;
});

// 読み取りは同時に1つだけ。urgent（手で押した）のときは、動いている自動の読み取りを途中でやめさせる
let running = Promise.resolve(), stopAuto = false;
function oneAtATime(fn, urgent) {
  if (urgent) stopAuto = true;
  const p = running.then(() => { if (urgent) stopAuto = false; return fn(); });
  running = p.catch(() => {});
  return p;
}
const own = new Set(); // この拡張が読むために開いたタブ

const loginStopped = async () => { const m = (await chrome.storage.local.get("acct")).acct; return !!m && (m.fails >= MAX_LOGIN || m.err === "form"); };

// base の一覧から n 日分を読む。{ok, days:[{d,ok,rows}]} か {ok:false, error}
//   手で押したとき：最小化したウィンドウ・5タブ。ログインが必要ならその画面を見せる
//   自動（auto）　：今あるウィンドウの裏のタブ・少ないタブで静かに読む（ウィンドウを作ると一瞬前に出て、入力のじゃまになるため）
async function readTms(base, n, { prog = () => {}, auto = false } = {}) {
  const old = (await chrome.storage.session.get("rdTabs")).rdTabs || []; // 前の読み取りが途中で切れて残ったタブ
  for (const id of old) await chrome.tabs.remove(id).catch(() => {});
  let winId = null, host = null, tab;
  if (auto) {
    const ws = (await chrome.windows.getAll({ windowTypes: ["normal"] })).filter((w) => !w.incognito);
    host = ws.find((w) => !w.focused) || ws[0] || null;
  }
  if (host) tab = await chrome.tabs.create({ windowId: host.id, url: "about:blank", active: false });
  else try {
    const win = await chrome.windows.create({ url: "about:blank", state: "minimized", focused: false });
    winId = win.id; tab = win.tabs && win.tabs[0];
    keepMin(winId).catch(() => {}); // 裏で最小化し直す（読み込みは待たせない）
    if (!tab) tab = (await chrome.tabs.query({ windowId: winId }))[0];
  } catch (e) {
    winId = null; tab = await chrome.tabs.create({ url: "about:blank", active: false });
  }
  const tabs = [tab.id]; own.add(tab.id);
  const note = () => chrome.storage.session.set({ rdTabs: tabs });
  const forget = async () => { for (const id of tabs) own.delete(id); await chrome.storage.session.remove("rdTabs"); };
  const closeAll = async () => {
    await unblockExtras();
    for (const id of tabs) await chrome.tabs.remove(id).catch(() => {}); // 最後のタブを閉じるとウィンドウも閉じる
    await forget();
  };
  try {
    const want = auto ? (n > 10 ? 3 : 1) : Math.max(1, Math.min(WORKERS, n - 1));
    while (tabs.length < want) {
      const t = await chrome.tabs.create(Object.assign({ url: "about:blank", active: false }, winId != null ? { windowId: winId } : host ? { windowId: host.id } : {}));
      tabs.push(t.id); own.add(t.id);
    }
    await note();
    await blockExtras(tabs);
    let first, tried = false;
    for (let k = 0; k < 2; k++) { // 失敗したら1回だけやり直す
      await openList(tab.id, base);
      first = await readDay(tab.id, base).catch((e) => ({ ok: false, error: String(e && e.message || e) }));
      if (first.ok) break;
      if (first.error !== "login") continue;
      if (tried) break; // 入れたのに、またログイン画面
      tried = true;
      const li = await autoLogin(tab.id);
      if (li === "ok") { k = -1; continue; } // 入り直せたので、最初から読む
      if (li === "reject" && auto && !await loginStopped()) first = { ok: false, error: "relogin" }; // 10分後にもう一度だけ試す
      break;
    }
    if (!first.ok) {
      if (first.error === "login" && !auto) { // ログイン画面を見せる（画像も出るように止めるのをやめる）
        await unblockExtras();
        for (const id of tabs.slice(1)) chrome.tabs.remove(id).catch(() => {});
        await forget(); // このタブは残す
        await chrome.tabs.reload(tab.id).catch(() => {});
        if (winId != null) { shown.add(winId); await chrome.windows.update(winId, { state: "normal", focused: true }); }
        await chrome.tabs.update(tab.id, { active: true });
      } else await closeAll();
      return { ok: false, error: first.error || "fail" };
    }
    if (first.d && first.d !== base) { await closeAll(); return { ok: false, error: "date" }; }
    const days = [{ d: base, ok: true, rows: first.rows }];
    let done = 1, next = 1;
    prog(done, n);
    // 残りの日を手分けして読む
    await Promise.all(tabs.map(async (id) => {
      while (next < n && !(auto && stopAuto)) {
        const i = next++;
        days[i] = await readOne(id, addDays(base, i));
        prog(++done, n);
      }
    }));
    await closeAll();
    return { ok: true, days: days.filter(Boolean) };
  } catch (e) {
    await closeAll();
    return { ok: false, error: String(e && e.message || e) };
  }
}

// =====================================================================
// 自動の読み取り：1時間ごと（毎時50分）に TMS を読んで、この拡張の中（chrome.storage.local）にためる。
// メイク表のページを開いていなくても動く。ページは開いたとき・新しく読めたときに受け取る（content.js）。
//   "d:2026-12-22" = その日の一覧 {at, rows:[{r:部屋,n:何泊目/何泊,t:プランの[ ]の文字,c:チェックイン済み}]}（お客様の名前は読まない）
//   "st" = {state:"ok"|"login"|"fail", at:最後に試した時刻, okAt:最後に読めた時刻, fullAt:60日を最後に読んだ時刻}
// 過ぎた日の一覧は TMS では読み直せない（チェックアウトすると一覧から消える）ので、最後に読んだものを残して月の集計に使う
const FULL_MS = 6 * 3600e3, KEEP_DAYS = 400;
// 読み取りの記録（最近7日）。ページの「最終取込」を押すと見られる
async function addLog(e) {
  const log = ((await chrome.storage.local.get("log")).log || []).filter((x) => x.t > Date.now() - 7 * 864e5);
  log.push(Object.assign({ t: Date.now() }, e));
  await chrome.storage.local.set({ log });
}
async function setState(state, full) {
  const st = (await chrome.storage.local.get("st")).st || {}, was = st.state, now = Date.now();
  st.state = state; st.at = now;
  if (state === "ok") { st.okAt = now; if (full) st.fullAt = now; }
  await chrome.storage.local.set({ st });
  const bad = state === "login" || (state === "fail" && now - (st.okAt || 0) > 3 * 3600e3); // 一時的な失敗では知らせない
  await chrome.action.setBadgeBackgroundColor({ color: "#C0392B" });
  await chrome.action.setBadgeText({ text: bad ? "!" : "" });
  const stop = state === "login" && await loginStopped(); // 保存したアカウントで入れない
  await chrome.action.setTitle({ title: stop ? "TMSに自動でログインできません（押すと設定を開きます）" : state === "login" ? "TMSにログインしてください（押すとTMSを開きます）" : bad ? "TMSを読めていません（押すとTMSを開きます）" : "メイク表を開く" });
  if (state === "login" && was !== "login") // ログインが切れたときに1回だけ知らせる
    chrome.notifications.create("login", { type: "basic", iconUrl: "icon.png", title: stop ? "TMSに自動でログインできません" : "TMSにログインしてください", message: stop ? "設定で、IDとパスワードを入れ直してください。" : "ログインすると、OUT数の自動更新が続きます。", requireInteraction: true }, () => void chrome.runtime.lastError);
  if (state === "ok") chrome.notifications.clear("login", () => void chrome.runtime.lastError);
}
async function saveDays(days, n) {
  const at = Date.now(), bt = bizToday(), put = {}, out = [];
  const cur = await chrome.storage.local.get(days.map((x) => "d:" + x.d));
  for (const x of days) {
    if (!x.ok) { out.push(x); continue; }
    const k = "d:" + x.d, c = cur[k];
    let rows = x.rows;
    // 急に0件になったら、TMSの表示の失敗かもしれない。1回目は前のデータを残し、次も0件なら本当に0件とする
    if (!rows.length && c && c.rows.length > 2 && !c.z) { put[k] = Object.assign({}, c, { z: 1 }); out.push({ d: x.d, ok: true, rows: c.rows }); continue; }
    // 夜中（0〜6時）に早くチェックアウトした部屋は一覧から消える。その日のOUTなので残す
    if (x.d === bt && ymd(new Date()) !== bt && c) {
      const has = new Set(rows.map((y) => y.r));
      rows = rows.concat(c.rows.filter((y) => { const q = y.n.split("/"); return y.c && y.r && q[0] === q[1] && !has.has(y.r); }));
    }
    put[k] = { at, rows }; out.push({ d: x.d, ok: true, rows });
  }
  await chrome.storage.local.set(put);
  await setState("ok", n >= 60 && days.filter((x) => x.ok).length >= 55);
  return out;
}
// 失敗したときは10分後にやり直す（続けて5回まで。そのあとは次の1時間ごとの回）。
// 6時をすぎると前の夜の一覧は読めなくなるので、10分後では間に合わないときは2分後
const RETRY_MAX = 5;
const retryMin = (t) => (bizDay(t + 11 * 60e3) !== bizDay(t) ? 2 : 10);
const bizDay = (t) => ymd(new Date(t - BIZ_CUTOFF_H * 3600e3));
async function autoRead(re) {
  if (autoRead.on) return; // もう動いている・順番を待っている
  autoRead.on = true;
  try {
    await oneAtATime(async () => {
      const got = await chrome.storage.local.get(["st", "tries"]), st = got.st || {}, tries = re ? got.tries || 0 : 0;
      const n = Date.now() - (st.fullAt || 0) > FULL_MS ? 60 : 5; // ふだんは5日分。6時間に1回は60日分
      const res = await readTms(bizToday(), n, { auto: true });
      const miss = res.ok && res.days.some((x) => !x.ok); // 読めなかった日がある
      const s = res.ok ? (miss ? "fail" : "ok") : res.error === "login" ? "login" : "fail";
      await addLog(Object.assign({ s, n: res.ok ? res.days.length : n, a: 1 }, re ? { re: 1 } : {}));
      if (res.ok) await saveDays(res.days, n); else await setState(s);
      const again = s === "fail" && tries < RETRY_MAX; // ログイン切れは、本人がログインしたら読む
      await chrome.storage.local.set({ tries: again ? tries + 1 : 0 });
      if (again) chrome.alarms.create("retry", { delayInMinutes: retryMin(Date.now()) }); else await chrome.alarms.clear("retry");
    });
    // 古い日を消す
    const lim = "d:" + addDays(bizToday(), -KEEP_DAYS), all = Object.keys(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(all.filter((k) => k.startsWith("d:") && k < lim));
  } catch (e) {} finally { autoRead.on = false; }
}
async function ensureAuto() {
  if (!await chrome.alarms.get("auto")) {
    const t = new Date(); t.setMinutes(50, 0, 0); if (t <= new Date()) t.setHours(t.getHours() + 1); // 夜勤の日が変わる6時の直前（5:50）にも読む
    chrome.alarms.create("auto", { when: t.getTime(), periodInMinutes: 60 });
  }
}
async function autoSoon() { // Chromeを開いたとき・拡張を入れたとき：1時間以上読んでいなければ30秒後に読む
  await ensureAuto();
  const st = (await chrome.storage.local.get("st")).st || {};
  if (Date.now() - (st.okAt || 0) > 3600e3) chrome.alarms.create("autoNow", { delayInMinutes: 0.5 });
}
chrome.runtime.onInstalled.addListener(autoSoon);
chrome.runtime.onStartup.addListener(autoSoon);
ensureAuto();
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "auto" || a.name === "autoNow") autoRead(); if (a.name === "retry") autoRead(true); });
chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.type === "AUTO_NOW") autoRead(); });
// 自分でログインし直したら、すぐ読む（開いているページのURLを見るだけ）
chrome.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (info.status !== "complete" || own.has(id) || !tab.url || !tab.url.startsWith(TMS + "/") || tab.url.startsWith(TMS + "/lgn")) return;
  const st = (await chrome.storage.local.get("st")).st;
  if (st && st.state === "login") autoRead();
});
const openTmsOrPage = async () => {
  const st = (await chrome.storage.local.get("st")).st || {};
  if (st.state === "login" && await loginStopped()) return chrome.runtime.openOptionsPage();
  chrome.tabs.create({ url: st.state === "login" || st.state === "fail" ? TMS + "/" : PAGE });
};
chrome.action.onClicked.addListener(openTmsOrPage);
// 設定画面で保存したとき：すぐログインを試し、入れたらそのまま読む。もうログイン中なら試せないので、次に切れたときに使う
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "LOGIN_TEST" || !(sender.url || "").startsWith(chrome.runtime.getURL(""))) return; // 設定画面からだけ
  oneAtATime(async () => {
    const t = await chrome.tabs.create({ url: "about:blank", active: false });
    own.add(t.id);
    try {
      await go(t.id, listUrl(bizToday()));
      const u = (await chrome.tabs.get(t.id)).url || "";
      if (isLogin(u)) return await autoLogin(t.id);
      if (!u.startsWith(TMS + "/")) return "net"; // つながらない
      const m = (await chrome.storage.local.get("acct")).acct;
      if (m) await chrome.storage.local.set({ acct: { ...m, now: 1 } });
      return "now";
    } finally { await chrome.tabs.remove(t.id).catch(() => {}); own.delete(t.id); }
  }, true).then((r) => { reply(r); if (r === "ok" || r === "now") autoRead(); }).catch(() => reply("net"));
  return true;
});
// 入れたとき・新しい版にしたとき、アカウントがまだなければ設定画面を出す
chrome.runtime.onInstalled.addListener(async (e) => {
  if (e.reason !== "install" && e.previousVersion === chrome.runtime.getManifest().version) return;
  if ((e.reason === "install" || e.reason === "update") && !(await chrome.storage.local.get("acct")).acct) chrome.runtime.openOptionsPage();
});
chrome.notifications.onClicked.addListener((id) => { if (id === "login") { chrome.notifications.clear(id); openTmsOrPage(); } });


// =====================================================================
// スマホからの「データ更新」の依頼（クラウドの req）を見て、メイク表のページを最小化したウィンドウで開く。
// ページが TMS を読んでクラウドに保存し、終わったら REMOTE_DONE を送ってくるので閉じる。
// クラウドの URL・合言葉はメイク表 index.html の CLOUD_URL・CLOUD_PASS と同じ
const CLOUD_URL = "";
const CLOUD_PASS = "9";
const PAGE = "https://kyouuuuu2-cpu.github.io/meiku-hyo-nijojo/";
async function cloud(b) {
  const r = await fetch(CLOUD_URL, { method: "POST", body: JSON.stringify(Object.assign({ pass: CLOUD_PASS }, b)) });
  return r.json();
}
function ensureAlarm() {
  if (!CLOUD_URL) return; // 保存先がなければ依頼を見に行かない
  chrome.alarms.get("poll", (a) => { if (!a) chrome.alarms.create("poll", { periodInMinutes: 0.5 }); });
}
chrome.runtime.onInstalled.addListener(ensureAlarm);
chrome.runtime.onStartup.addListener(ensureAlarm);
ensureAlarm();
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "poll") poll(); });
let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  try {
    const st = await chrome.storage.local.get(["reqAt", "doneId", "rmWin", "rmAt"]);
    if (st.rmWin != null) { // 読んでいる最中。10分たっても終わらなければ閉じる
      if (Date.now() - (st.rmAt || 0) < 10 * 60e3) return;
      chrome.windows.remove(st.rmWin).catch(() => {});
      await chrome.storage.local.remove(["rmWin", "rmAt"]);
    }
    const h = await cloud({ action: "head" });
    if (!h.ok || !h.at || !h.at.req || h.at.req === st.reqAt) return; // 依頼は変わっていない
    await chrome.storage.local.set({ reqAt: h.at.req });
    const g = await cloud({ action: "get", keys: ["req"] });
    const d = g.ok && g.res && g.res.req && g.res.req.data;
    if (!d || !d.ask) return;
    const a = d.ask;
    if (a.id === st.doneId || Date.now() - a.at > 5 * 60e3) return; // もう見た・古い依頼
    if (d.res && d.res.id === a.id) return; // ほかのパソコンが受けた
    await chrome.storage.local.set({ doneId: a.id });
    const url = PAGE + "#remote=" + a.id;
    let winId = null;
    try { winId = (await chrome.windows.create({ url, state: "minimized", focused: false })).id; keepMin(winId).catch(() => {}); }
    catch (e) { const t = await chrome.tabs.create({ url, active: false }); winId = t.windowId; await chrome.storage.local.set({ rmTab: t.id }); }
    await chrome.storage.local.set({ rmWin: winId, rmAt: Date.now() });
  } catch (e) {
  } finally { polling = false; }
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || msg.type !== "REMOTE_DONE") return;
  (async () => {
    const st = await chrome.storage.local.get(["rmWin", "rmTab"]);
    const tab = sender.tab;
    if (tab && st.rmTab != null && tab.id === st.rmTab) chrome.tabs.remove(tab.id).catch(() => {}); // ウィンドウを作れなかったとき（裏のタブ）
    else if (tab && st.rmWin != null && tab.windowId === st.rmWin) chrome.windows.remove(st.rmWin).catch(() => {});
    await chrome.storage.local.remove(["rmWin", "rmAt", "rmTab"]);
  })();
});
chrome.windows.onRemoved.addListener(async (id) => {
  const st = await chrome.storage.local.get(["rmWin"]);
  if (st.rmWin === id) await chrome.storage.local.remove(["rmWin", "rmAt", "rmTab"]);
});
