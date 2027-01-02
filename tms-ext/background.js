// TMSの予約検索ページを開き、画面に出ているRESV・C/INの一覧を読む。お客様の名前は隠れ連泊を見つけるためにくらべるだけで、残さない（pairNames）
// 今日から n 日分、日付を1日ずつ変えて読む（メイク表・リネン発注・フル清掃・1か月のOUT数で使う）
importScripts("config.js", "account.js", "sync.js", "page.js", "hidden.js");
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
  if (Hidden.is(tabId)) return Hidden.go(tabId, url);
  const w = waitComplete(tabId);
  try { await chrome.tabs.update(tabId, { url }); } catch (e) { w.stop(); throw e; } // タブが閉じられた
  await w;
}

// tabId は、タブの番号か、見えないページの中の枠（"h0" など。hidden.js）。どちらでも同じように使う
async function runIn(tabId, name, args = []) {
  if (Hidden.is(tabId)) return Hidden.run(tabId, name, args);
  // ページが固まると返事が来ない。待ち続けると、あとの読み取りが全部止まるので、時間で切る（見えないページは hidden-page.js が同じ時間で切る）
  const res = await limit(chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: TMS_PAGE[name], args }), RUN_MS);
  return res[0] && res[0].result;
}
const RUN_MS = 90e3, READ_MS = 15 * 60e3; // 1つの頼み／読み取り全体の上限
function limit(p, ms) { // ms で返ってこなければ Error("timeout")
  let t;
  return Promise.race([p, new Promise((_, ng) => { t = setTimeout(() => ng(new Error("timeout")), ms); })]).finally(() => clearTimeout(t));
}
const pageInfo = (tabId) => (Hidden.is(tabId) ? Hidden.info(tabId) : chrome.tabs.get(tabId)); // {url, status}
async function readDay(tabId, d) {
  const r = await runIn(tabId, "readInPage", [d, nameCol]) || { ok: false, error: "読み取れませんでした" };
  if (r.nc > 0) nameCol = r.nc; // 先の日は部屋がまだ決まっていなくて列を見つけられないので、最初の日で見つけた列を使う
  return r;
}
let nameCol = 0;

// =====================================================================
// 隠れ連泊（v4.0、陳さんの希望）：同じお客様が、続いた2つの予約に分かれているのを見つける。
//   最後の夜の予約（n＝m/m）と、次の日から始まる予約（1/k）のお名前をくらべ、最後の夜の行に h を付ける
//     h＝{k:次の予約の泊数, t:次の予約の部屋タイプの文字, r:決まっていれば部屋}　0＝くらべて、同じ人はいなかった　なし＝くらべられなかった
//   お名前（w）はここで必ず消す。chrome.storage・データベース・ページ・記録には出さない
function sameName(a, b) { // 姓と名が入れかわる・ミドルネームの欄がちがう・片方にだけある、でも同じとみなす
  const cut = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFKC").toUpperCase().split(/[^\p{L}\p{M}ー]+/u).filter((x) => x && !/^(MR|MRS|MS|MISS|様)$/.test(x));
  const A = cut(a), B = cut(b), key = (l) => [...l.join("")].sort().join("");
  if (!A.length || !B.length) return false;
  if (key(A) === key(B)) return true; // 順番・区切りのちがい
  const [s, l] = A.length <= B.length ? [A, [...B]] : [B, [...A]];
  return s.length >= 2 && s.every((x) => { const i = l.indexOf(x); if (i < 0) return false; l.splice(i, 1); return true; });
}
function pairNames(days) {
  const by = new Map(days.filter((x) => x.ok).map((x) => [x.d, x.rows])), q = (x) => x.n.split("/").map(Number);
  for (const [d, rows] of by) {
    const next = by.get(addDays(d, 1));
    if (!next) continue;
    const first = next.filter((x) => q(x)[0] === 1), last = rows.filter((x) => x.r && x.w && q(x)[0] === q(x)[1]), used = new Set();
    // 1人で何部屋も取っていることがあるので、同じ部屋・同じタイプ・そのほかの順に1つずつ組にする
    for (const fit of [(a, b) => a.r === b.r, (a, b) => !b.r && a.t === b.t, () => true])
      for (const a of last) {
        if (a.h) continue;
        const b = first.find((x) => x.w && !used.has(x) && fit(a, x) && sameName(a.w, x.w));
        if (b) { used.add(b); a.h = { k: q(b)[1], t: b.t || "", r: b.r || "" }; }
      }
    if (first.every((x) => x.w)) for (const a of last) if (!a.h) a.h = 0;
  }
  for (const x of days) for (const r of x.rows) delete r.w;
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
// ページは毎回 TMS に聞き直す（v4.7）。Chrome は「ログインしていないのでログイン画面へ」という移動を覚えてしまい、
// ログインしたあとも TMS に聞かずにログイン画面へ戻していた（2027-01-01 二条駅前の足あとと同じ動きを、301 を返す作り物の TMS で再現）
const FRESH_ID = 3;
const freshPages = (tabIds) => chrome.declarativeNetRequest.updateSessionRules({
  removeRuleIds: [FRESH_ID],
  addRules: [{ id: FRESH_ID, priority: 1,
    action: { type: "modifyHeaders", requestHeaders: [{ header: "cache-control", operation: "set", value: "no-cache" }] },
    condition: { tabIds, requestDomains: ["v4.tms.ninehours.co.jp"], resourceTypes: ["main_frame", "sub_frame"] } }]
}).catch(() => {});
const unblockExtras = () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [BLOCK_ID] }).catch(() => {});

// =====================================================================
// 自動ログイン：本人が設定画面（options.html）で入れたアカウントで、ログイン画面が出たときだけ入り直す。
// 間違ったまま何度も送るとアカウントが止められるかもしれないので、続けて MAX_LOGIN 回だめなら、入れ直すまで送らない
//   "acct" = {fails:続けて失敗した回数, okAt:最後に自動でログインした時刻, err:"reject"|"form", now:ログイン中で試していない}
const MAX_LOGIN = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isLogin = (url) => !!url && url.startsWith(TMS + "/lgn");
const within = (p, ms) => Promise.race([p, sleep(ms).then(() => null)]); // ページの alert などで返ってこないとき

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
  const res = await within(runIn(tabId, "fillLogin", [a.id, a.pw, TMS]).catch(() => null), 15000);
  if (/^form/.test(res)) { trail.push("login:" + res); await note(Hidden.is(tabId) ? m : { ...m, err: "form", now: 0 }); return "form"; } // 見えないページだけの事情かもしれないので、そこでは止めない
  let loaded = false, same = 0; // ログイン画面が読み込み直されて、そのまま3秒たったら断られたとみなす
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    const t = await pageInfo(tabId).catch(() => null);
    if (!t) break;
    if (t.status === "loading") { loaded = true; same = 0; continue; }
    if (t.url && t.url.startsWith(TMS + "/") && !isLogin(t.url)) { step("login", t.url); await note({ fails: 0, okAt: Date.now() }); return "ok"; }
    if (++same >= (loaded ? 6 : 30)) break;
  }
  // 画面が動かなくても、入れていることがある（枠の中では、ページ全体を移そうとする画面が止められる）。一覧を開いて確かめる
  const said = await within(runIn(tabId, "loginSaid").catch(() => null), 3000);
  await go(tabId, listUrl(bizToday())).catch(() => {});
  const u = ((await pageInfo(tabId).catch(() => null)) || {}).url || "";
  if (u.startsWith(TMS + "/") && !isLogin(u)) { await note({ fails: 0, okAt: Date.now() }); return "ok"; }
  trail.push("login:" + (res ? "sent" : "x") + (said ? "「" + said.split(a.id).join("*").slice(0, 60) + "」" : ""));
  return "reject";
}

// 見えないページで入れないとき、タブでログインする（v4.6）。返事は autoLogin と同じ。
// タブは opened に入れて、読み終わったら呼んだ側が closeLogin で閉じる（最後のウィンドウを閉じると、ログインも消えるため）
async function tabLogin(opened) {
  const ws = (await chrome.windows.getAll({ windowTypes: ["normal"] })).filter((w) => !w.incognito), host = ws.find((w) => !w.focused) || ws[0];
  let tab;
  if (host) tab = await chrome.tabs.create({ windowId: host.id, url: "about:blank", active: false });
  else { // Chrome のウィンドウが1つもない（アプリだけ開いているときも）
    const w = await chrome.windows.create({ url: "about:blank", state: "minimized", focused: false });
    keepMin(w.id).catch(() => {});
    tab = w.tabs && w.tabs[0] || (await chrome.tabs.query({ windowId: w.id }))[0];
  }
  own.add(tab.id); opened.push(tab.id);
  await chrome.storage.session.set({ rdTabs: [tab.id] }); // 途中で切れたら、次の読み取りで閉じる
  await freshPages([-1, tab.id]);
  try {
    await go(tab.id, listUrl(bizToday()));
    const u = (await chrome.tabs.get(tab.id)).url || "";
    const r = isLogin(u) ? await autoLogin(tab.id) : u.startsWith(TMS + "/") ? "ok" : "none";
    if (r === "ok") await openList(tab.id, bizToday()); // 入ったばかりはトップへ戻されるので、一覧まで1回開いておく
    return r;
  } catch (e) { return "none"; }
}
async function closeLogin(opened) {
  if (!opened.length) return;
  for (const id of opened) { await chrome.tabs.remove(id).catch(() => {}); own.delete(id); }
  await chrome.storage.session.remove("rdTabs");
}
// タブを前に出す。ウィンドウが1つもないと tabs.create は "No current window" で失敗する（2027-01-01 二条駅前）
async function openTab(url) {
  const w = (await chrome.windows.getAll({ windowTypes: ["normal"] })).filter((x) => !x.incognito).sort((a, b) => b.focused - a.focused)[0];
  if (!w) return chrome.windows.create({ url, focused: true });
  await chrome.tabs.create({ windowId: w.id, url, active: true });
  await chrome.windows.update(w.id, { focused: true });
}

// 入ったばかりだと、予約検索の住所を開いてもトップページに戻される（2026-12-22 四条堀川、2027-01-01 二条駅前の写真から）。
// 人と同じ道で入り直す：① BOOKING SEARCH を押してから、その日を開く ② トップページの中から、じかにその日を開く（CHECK IN ボタンと同じ道）
// 住所だけでなく、一覧のボタンが出たかまで見る（開いたあとでトップへ移されることもあるので）
async function openList(tabId, d) {
  const at = async () => (await pageInfo(tabId)).url || "";
  const isTop = (u) => u.startsWith(TMS + "/") && !isLogin(u) && !u.startsWith(TMS + "/rsv/sch");
  const ready = async (how) => { // true＝一覧が出た・これ以上やっても同じ
    const r = await runIn(tabId, "listReady").catch(() => null), u = await at();
    step(how, u, r);
    return !!(r && r.ok) || isLogin(u) || !u.startsWith(TMS + "/");
  };
  const inside = async (name, args) => { // ページの中から移る（どのページから来たかが TMS に伝わる）
    const w = Hidden.is(tabId) ? Hidden.next(tabId, 15000) : waitComplete(tabId);
    const res = await within(runIn(tabId, name, args).catch(() => null), 5000);
    if (res) await within(w, 15000);
    w.stop();
    return res;
  };
  await go(tabId, listUrl(d));
  if (await ready("open")) return;
  if (isTop(await at())) {
    if (!await inside("pressBooking", [])) await go(tabId, TMS + "/rsv/sch/"); // ボタンが見つからないとき。行き先はボタンと同じ
    await ready("press"); // 予約検索の準備が終わるのを待つ
    await inside("goTo", [listUrl(d)]);
    if (await ready("date")) return;
  }
  if (isTop(await at())) { await inside("goTo", [listUrl(d)]); await ready("top"); }
}
// 読めなかったときに、どこで止まったかを設定画面で見せるための足あと。残すのは、ページの種類（/rsv/sch など）とボタンの有無だけ。お客様の情報は入れない
//   "trail" = {t, s:[…]}（最後に読めなかった回だけ）
let trail = [];
const step = (how, url, r) => {
  const p = url.startsWith(TMS + "/") ? new URL(url).pathname.replace(/[^a-z/]/gi, "").slice(0, 20) : "?";
  trail.push(how + ":" + p + (r ? (r.ok ? "+" : "-") + r.n : "x"));
};

async function readOne(tabId, d) {
  let r = { ok: false };
  for (let k = 0; k < 2 && !r.ok && r.error !== "timeout"; k++) { // 失敗したら1回だけやり直す（固まったページは、やり直しても待つだけ）
    try { await openList(tabId, d); r = await readDay(tabId, d); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    if (r.ok && r.d && r.d !== d) r = { ok: false, error: "date" }; // 日付が変わっていない
  }
  return { d, ok: !!r.ok, rows: r.ok ? r.rows : [], ...(r.ok ? {} : { error: r.error }) };
}

// 失敗の理由。記録（log の w）に残し、ページの「最終取込」で見せる（言葉は index.html の LOG_WHY）。
// 分からないものは "other" にして、もとの文を m に残す
function why(error) {
  const e = String(error || "");
  if (/^(net|login|relogin|date|empty|timeout)$/.test(e)) return { w: e };
  if (e.startsWith("RESV / C/IN")) return { w: "screen" };
  return { w: "other", m: e.slice(0, 120) };
}
const dayWhy = (days) => { const x = days.find((y) => !y.ok); return x ? why(x.error) : {}; };

// ページの「データ更新」：手で押したとき。自動の読み取りが動いていたら、そちらを止めて先に読む
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "READ_TMS") return;
  const from = sender.tab && sender.tab.id;
  const prog = (i, n) => { if (from != null) chrome.tabs.sendMessage(from, { type: "TMS_PROGRESS", i, n }).catch(() => {}); };
  const n = Math.max(1, Math.min(62, msg.days || 1));
  // start＝最初に読む一覧の日（ページが指定。なければ今の夜勤の日）。今日より前は読まない
  const base = (typeof msg.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(msg.start) && msg.start > bizToday()) ? msg.start : bizToday();
  oneAtATime(() => readTms(base, n, { prog }), true).then(async (res) => {
    if (!res.ok) { const s = res.error === "login" ? "login" : "fail"; await addLog({ s, n, a: 0, ...why(res.error) }); await setState(s); reply(res); Sync.tell(s); return; }
    await addLog({ s: "ok", n, a: 0, ...dayWhy(res.days) });
    const days = await saveDays(res.days);
    Sync.tell("ok");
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
// まず見えないページで読む（ウィンドウもタブも出ない）。だめなら、今までどおりタブで読む（readTabs）
//   "hid" = {okAt:見えないページで最後に読めた時刻, bad:続けてだめだった回数, at:最後に試した時刻, how:"hidden"|"tab" 最後に読めた方法, howAt}
const HID_BAD = 3, HID_WAIT = 6 * 3600e3; // 続けて3回だめなら、しばらくは最初からタブで読む
let gen = 0; // 読み取りの番号。変わっていたら、前の読み取りの残りなのでやめる
// 途中で何が起きても投げずに {ok:false, error} を返す（記録とやり直しは、呼んだ側がこの返事を見てするため）
async function readTms(base, n, opt = {}) {
  const live = setInterval(() => chrome.runtime.getPlatformInfo().catch(() => {}), 20000); // 待っているあいだ、拡張の裏側が止まらないように
  gen++;
  nameCol = 0; trail = [];
  try {
    const r = await limit(readBoth(base, n, opt), READ_MS);
    if (r.ok) pairNames(r.days);
    await chrome.storage.local.set({ trail: r.ok ? null : { t: Date.now(), s: [...trail.slice(0, 20), why(r.error).w] } });
    return r;
  } catch (e) { // 時間切れなら、残った読み取りも片づける（次の読み取りとぶつからないように）
    gen++;
    await chrome.storage.local.set({ trail: { t: Date.now(), s: [...trail.slice(0, 20), why(e && e.message || e).w] } }).catch(() => {});
    await Hidden.close(); await closeOld().catch(() => {});
    return { ok: false, error: String(e && e.message || e) };
  }
  finally { clearInterval(live); }
}
const online = () => fetch(TMS + "/", { method: "HEAD", credentials: "omit", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10000) }).then(() => true, () => false);
async function readBoth(base, n, opt) {
  const getHid = async () => (await chrome.storage.local.get("hid")).hid || {};
  const setHid = async (x) => chrome.storage.local.set({ hid: { ...await getHid(), ...x } });
  const h = await getHid();
  let was = null; // 見えないページでの結果
  if (!((h.bad || 0) >= HID_BAD && Date.now() - (h.at || 0) < HID_WAIT)) {
    const r = await readHidden(base, n, opt, !!h.okAt).catch((e) => ({ ok: false, error: String(e && e.message || e) }));
    if (r.ok) { await setHid({ okAt: Date.now(), at: Date.now(), bad: 0, how: r.how, howAt: Date.now() }); return r; }
    was = r;
    if (r.final) return { ok: false, error: r.error };
    if (!await online()) return { ok: false, error: "net" }; // つながらないときは、タブでも読めない
    await setHid({ at: Date.now(), bad: r.error === "login" ? h.bad || 0 : (h.bad || 0) + 1 });
    if (h.okAt && !r.tab && r.error !== "login" && (h.bad || 0) + 1 < HID_BAD) return { ok: false, error: r.error }; // 見えないページで読めたことがあるPCでは、すぐにタブを出さず、次の回にまた試す（v4.5、陳さんの希望）
  trail.push("|");
  } else if (!await online()) return { ok: false, error: "net" };
  const r = await readTabs(base, n, opt);
  if (r.ok) await setHid({ how: "tab", howAt: Date.now() });
  return r.skip && was ? { ok: false, error: was.error } : r;
}

// 見えないページ（offscreen）で読む。final＝タブで読み直しても同じなので、ここで終わる
//   proven＝前に見えないページで読めたことがある。ないうちは、ログイン画面や0件は見えないページのせいかもしれないので、タブで確かめる
async function readHidden(base, n, { prog = () => {}, auto = false }, proven) {
  const want = auto ? (n > 10 ? 3 : 1) : Math.max(1, Math.min(WORKERS, n - 1)), opened = [];
  try {
    let pages = await Hidden.open(want);
    await freshPages([-1]);
    await blockExtras([-1]); // タブではないページ
    let first, by = "", again = false; // by＝ログインを試した場所（""→"hidden"→"tab"）
    const ver = chrome.runtime.getManifest().version, hid = async (x) => chrome.storage.local.set({ hid: { ...(await chrome.storage.local.get("hid")).hid, ...x } });
    for (;;) {
      await openList(pages[0], base);
      first = await readDay(pages[0], base);
      if (!first.ok && first.error !== "login" && first.error !== "timeout" && !again) { again = true; trail.push("/"); continue; } // もう一度同じ道を行くと入れることがある（2027-01-01 二条駅前、1回目は失敗、すぐあとの2回目は成功）
      if (first.ok || first.error !== "login") break;
      if (!proven) return first;
      const m = (await chrome.storage.local.get("acct")).acct;
      if (by === "tab") { by = "tabRead"; pages = opened; continue; } // タブでは入れているのに、見えないページでは入れていない。そのままタブで読む
      if (by === "tabRead" || !m || await loginStopped()) return { ...first, final: auto };
      // まず見えないページで入る。入れない・入れたのに一覧を開くとまたログイン画面になる（2027-01-01 二条駅前）ときは、タブで入る。
      // そのPC（hid.tabLogin）では次からはじめからタブ。1回断られたあともタブ（むだに何度も送らない）
      if (!by && !m.fails && ((await chrome.storage.local.get("hid")).hid || {}).tabLogin !== ver) {
        by = "hidden";
        if (await autoLogin(pages[0]) === "ok") continue;
        if (await loginStopped()) return { ...first, final: auto };
      }
      const was = by;
      by = "tab";
      const li = await tabLogin(opened);
      if (li !== "ok") return { ok: false, error: auto && li === "reject" && !await loginStopped() ? "relogin" : "login", final: auto }; // 10分後にもう一度だけ試す
      if (was) await hid({ tabLogin: ver });
    }
    if (!first.ok) return { ...first, tab: by.startsWith("tab") }; // tab＝タブでログインし直したあとの失敗。readBoth がタブで読み直す
    if (first.d && first.d !== base) return { ok: false, error: "date" };
    if (!proven && !first.rows.length) return { ok: false, error: "empty" };
    return { ok: true, how: by === "tabRead" ? "tab" : "hidden", days: await readRest(pages, base, n, first, prog, auto) };
  } finally { await unblockExtras(); await Hidden.close(); await closeLogin(opened); }
}

// 残りの日を手分けして読む
async function readRest(pages, base, n, first, prog, auto) {
  const days = [{ d: base, ok: true, rows: first.rows }];
  const g = gen;
  let done = 1, next = 1;
  prog(done, n);
  await Promise.all(pages.map(async (id) => {
    while (next < n && g === gen && !(auto && stopAuto)) {
      const i = next++;
      days[i] = await readOne(id, addDays(base, i));
      prog(++done, n);
      if (days[i].error === "timeout") break; // このページは固まっている。残りはほかのページで読む
    }
  }));
  if (!(auto && stopAuto)) for (let i = 1; i < n; i++) days[i] ||= { d: addDays(base, i), ok: false, rows: [], error: "timeout" }; // 全部のページが固まって読めなかった日
  return days.filter(Boolean);
}

async function closeOld() { // 前の読み取りが途中で切れて残ったタブ
  const old = (await chrome.storage.session.get("rdTabs")).rdTabs || [];
  for (const id of old) await chrome.tabs.remove(id).catch(() => {});
  await chrome.storage.session.remove("rdTabs");
}
// タブで読む（見えないページで読めなかったとき）
//   どちらも今あるウィンドウの裏のタブで読む（ウィンドウを作ると一瞬前に出て、入力のじゃまになるため）
//   手で押したとき：5タブ。ウィンドウが1つもなければ最小化して作る。ログインが必要ならその画面を見せる　自動（auto）：少ないタブ
async function readTabs(base, n, { prog = () => {}, auto = false } = {}) {
  await closeOld();
  let winId = null, host = null, tab;
  const ws = (await chrome.windows.getAll({ windowTypes: ["normal"] })).filter((w) => !w.incognito);
  host = ws.find((w) => !w.focused) || ws[0] || null;
  if (!host && auto && ((await chrome.storage.local.get("hid")).hid || {}).okAt) return { ok: false, skip: true, error: "fail" }; // 自動のときに、ウィンドウを新しく出さない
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
    await freshPages(tabs);
    await blockExtras(tabs);
    let first, tried = false;
    for (let k = 0; k < 2; k++) { // 失敗したら1回だけやり直す
      await openList(tab.id, base);
      first = await readDay(tab.id, base).catch((e) => ({ ok: false, error: String(e && e.message || e) }));
      if (first.ok || first.error === "timeout") break;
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
        if (host) await chrome.windows.update(host.id, { focused: true });
      } else await closeAll();
      return { ok: false, error: first.error || "fail" };
    }
    if (first.d && first.d !== base) { await closeAll(); return { ok: false, error: "date" }; }
    const days = await readRest(tabs, base, n, first, prog, auto);
    await closeAll();
    return { ok: true, days };
  } catch (e) {
    await closeAll();
    return { ok: false, error: String(e && e.message || e) };
  }
}

// =====================================================================
// 自動の読み取り：1時間ごと（毎時50分）に TMS を読んで、この拡張の中（chrome.storage.local）にためる。
// メイク表のページを開いていなくても動く。ページは開いたとき・新しく読めたときに受け取る（content.js）。
//   "d:2026-12-22" = その日の一覧 {at, rows:[{r:部屋,n:何泊目/何泊,t:プランの[ ]の文字,c:チェックイン済み,h:隠れ連泊（pairNames）}]}（お客様の名前は入れない）
//   "st" = {state:"ok"|"login"|"fail", at:最後に試した時刻, okAt:最後に読めた時刻, fullAt:月末（readEnd）まで最後に読んだ時刻}
// 過ぎた日の一覧は TMS では読み直せない（チェックアウトすると一覧から消える）ので、最後に読んだものを残して月の集計に使う
// 読む終わりの日（index.html の readEnd と同じ）：月末まで。月末の5日前（12月なら26日）からは次の月の末まで
const DAYS = 7;
const daySpan = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
function readEnd(bt) {
  const [y, m] = bt.split("-").map(Number), e = ymd(new Date(y, m, 0));
  return daySpan(bt, e) > 5 ? e : ymd(new Date(y, m + 1, 0));
}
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
  await chrome.action.setTitle({ title: stop ? "TMSに自動でログインできません" : state === "login" ? "TMSにログインしてください" : bad ? "TMSを読めていません" : "SPI" });
  if (state === "login" && was !== "login") // ログインが切れたときに1回だけ知らせる
    chrome.notifications.create("login", { type: "basic", iconUrl: "icon.png", title: stop ? "TMSに自動でログインできません" : "TMSにログインしてください", message: stop ? "設定で、IDとパスワードを入れ直してください。" : "ログインすると、OUT数の自動更新が続きます。", requireInteraction: true }, () => void chrome.runtime.lastError);
  if (state === "ok") chrome.notifications.clear("login", () => void chrome.runtime.lastError);
}
async function saveDays(days) {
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
    // 次の日を読まなかった・お名前が取れなかったときは、前にくらべた結果を残す
    if (c) for (const y of rows) if (y.h === undefined && y.r) { const o = c.rows.find((z) => z.r === y.r && z.n === y.n); if (o && o.h !== undefined) y.h = o.h; }
    put[k] = { at, rows }; out.push({ d: x.d, ok: true, rows });
  }
  await chrome.storage.local.set(put);
  await setState("ok", days.some((x) => x.d >= readEnd(bt)) && days.filter((x) => x.ok).length >= days.length * 0.9);
  await upload();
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
      const bt = bizToday(), n = Date.now() - (st.fullAt || 0) > FULL_MS ? Math.max(DAYS, daySpan(bt, readEnd(bt)) + 1) : DAYS; // ふだんは7日分。6時間に1回は月末まで
      const res = await readTms(bt, n, { auto: true });
      const miss = res.ok && res.days.some((x) => !x.ok); // 読めなかった日がある
      const s = res.ok ? (miss ? "fail" : "ok") : res.error === "login" ? "login" : "fail";
      await addLog(Object.assign({ s, n: res.ok ? res.days.length : n, a: 1 }, re ? { re: 1 } : {}, res.ok ? dayWhy(res.days) : why(res.error)));
      if (res.ok) await saveDays(res.days); else await setState(s);
      const again = s === "fail" && tries < RETRY_MAX; // ログイン切れは、本人がログインしたら読む
      await chrome.storage.local.set({ tries: again ? tries + 1 : 0 });
      if (!res.ok) await upload(); // 前に送れなかった分
      await Sync.tell(s);
      if (again) chrome.alarms.create("retry", { delayInMinutes: retryMin(Date.now()) }); else await chrome.alarms.clear("retry");
    });
    // 古い日を消す
    const lim = "d:" + addDays(bizToday(), -KEEP_DAYS), all = Object.keys(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(all.filter((k) => k.startsWith("d:") && k < lim));
  } catch (e) { await addLog({ s: "fail", n: 0, a: 1, ...why(e && e.message || e) }).catch(() => {}); } finally { autoRead.on = false; }
}
// スマホから頼まれた読み取り（v3.6）：30秒ごとに見に行き、新しい頼みがあれば静かに読む。自動の読み取りの途中なら、そちらを止めて先に読む
//   "rqAt" = 最後に受けた頼みの時刻（サーバーの時刻）。受けたらすぐ残す（途中で止まっても、同じ頼みで何度もログインを試さない）
const ASK_OLD = 10 * 60e3; // これより古い頼みは、パソコンが止まっていた間のものなので読まない
async function checkAsk() {
  if (checkAsk.on) return;
  checkAsk.on = true;
  try {
    const x = await Sync.asked(), ask = x && +x.ask || 0;
    if (!ask || ask <= ((await chrome.storage.local.get("rqAt")).rqAt || 0)) return;
    await chrome.storage.local.set({ rqAt: ask });
    if (x.now - ask > ASK_OLD) return;
    await Sync.tell("run");
    let s = "fail";
    try {
      s = await oneAtATime(async () => {
        const n = DAYS, res = await readTms(bizToday(), n, { auto: true });
        const s = res.ok ? (res.days.some((x) => !x.ok) ? "fail" : "ok") : /login$/.test(res.error) ? "login" : "fail";
        await addLog({ s, n: res.ok ? res.days.length : n, a: 1, q: 1, ...(res.ok ? dayWhy(res.days) : why(res.error)) });
        if (res.ok) await saveDays(res.days); else { await setState(s); await upload(); }
        return s;
      }, true);
    } finally { await Sync.tell(s); }
  } catch (e) {} finally { checkAsk.on = false; }
}
async function ensureAsk() { // つないでいるときだけ見に行く
  const { fb } = await chrome.storage.local.get("fb");
  if (!fb) await chrome.alarms.clear("ask");
  else if (!await chrome.alarms.get("ask")) await chrome.alarms.create("ask", { delayInMinutes: 0.5, periodInMinutes: 0.5 });
}
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local" || !c.fb) return;
  const a = c.fb.oldValue, b = c.fb.newValue;
  if (!a !== !b) ensureAsk();
  if (a && b && a.code !== b.code) upload(); // 新しいコードに替わった（Sync.follow）：断られて送れなかった分を送る
});
async function ensureAuto() {
  if (!await chrome.alarms.get("auto")) {
    const t = new Date(); t.setMinutes(50, 0, 0); if (t <= new Date()) t.setHours(t.getHours() + 1); // 夜勤の日が変わる6時の直前（5:50）にも読む
    chrome.alarms.create("auto", { when: t.getTime(), periodInMinutes: 60 });
  }
}
async function autoSoon() { // Chromeを開いたとき・拡張を入れたとき：1時間以上読んでいなければ30秒後に読む
  await ensureAuto();
  await ensureAsk();
  const st = (await chrome.storage.local.get("st")).st || {};
  if (Date.now() - (st.okAt || 0) > 3600e3) chrome.alarms.create("autoNow", { delayInMinutes: 0.5 });
}
chrome.runtime.onInstalled.addListener(autoSoon);
chrome.runtime.onStartup.addListener(autoSoon);
ensureAuto();
ensureAsk();
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "auto" || a.name === "autoNow") autoRead(); if (a.name === "retry") autoRead(true); if (a.name === "ask") checkAsk(); });
chrome.runtime.onMessage.addListener((msg) => { if (msg && msg.type === "AUTO_NOW") autoRead(); });
// 自分でログインし直したら、すぐ読む（開いているページのURLを見るだけ）
chrome.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (info.status !== "complete" || own.has(id) || !tab.url || !tab.url.startsWith(TMS + "/") || tab.url.startsWith(TMS + "/lgn")) return;
  const st = (await chrome.storage.local.get("st")).st;
  if (st && st.state === "login") autoRead();
});
// アイコンを押したとき：いつも設定画面（PIN の後ろ）。右クリックに「オプション」を出さないため、manifest に options_ui は書かない（v3.9、陳さんの希望）
async function openSettings() {
  const url = chrome.runtime.getURL("options.html");
  const [c] = (await chrome.runtime.getContexts({ contextTypes: ["TAB"] })).filter((x) => x.documentUrl === url);
  if (!c) return openTab(url);
  await chrome.tabs.update(c.tabId, { active: true });
  await chrome.windows.update(c.windowId, { focused: true });
}
// ログインが切れた知らせを押したとき：自分でログインする TMS か、入れ直しがいるなら設定画面
const openLogin = async () => (await loginStopped() ? openSettings() : openTab(TMS + "/"));
chrome.action.onClicked.addListener(openSettings);
// 設定画面で保存したとき：すぐログインを試し、入れたらそのまま読む。もうログイン中なら試せないので、次に切れたときに使う
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "LOGIN_TEST" || !(sender.url || "").startsWith(chrome.runtime.getURL(""))) return; // 設定画面からだけ
  oneAtATime(async () => {
    const t = await chrome.tabs.create({ windowId: sender.tab && sender.tab.windowId, url: "about:blank", active: false });
    own.add(t.id);
    await freshPages([t.id]);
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
// 入れたとき・新しい版にしたとき、アカウントか同期がまだなら設定画面を出す
chrome.runtime.onInstalled.addListener(async (e) => {
  const a = e.reason === "update" && (await chrome.storage.local.get("acct")).acct; // 前の版で「画面の形が違う」と止まっていたら、新しい版でもう一度試す
  if (a && a.err === "form" && e.previousVersion !== chrome.runtime.getManifest().version) await chrome.storage.local.set({ acct: { fails: 0, now: 1 } });
  if (e.reason === "update" && e.previousVersion !== chrome.runtime.getManifest().version) { const { hid } = await chrome.storage.local.get("hid"); if (hid) await chrome.storage.local.set({ hid: { ...hid, bad: 0 } }); } // 前の版の失敗は数えない
  if (e.reason !== "install" && e.previousVersion === chrome.runtime.getManifest().version) return;
  if ((e.reason === "install" || e.reason === "update") && !(({ acct, fb }) => acct && fb)(await chrome.storage.local.get(["acct", "fb"]))) openSettings();
});
chrome.notifications.onClicked.addListener((id) => { if (id === "login") { chrome.notifications.clear(id); openLogin(); } });

// =====================================================================
// 端末の同期：読めた一覧をスマホ・iPad へ送る（ページを開いていなくても届く）。送れなかった分は sent より新しいまま残り、次の回に送る
let uploading = Promise.resolve();
const upload = () => (uploading = uploading.then(() => Sync.upload(bizToday())).catch(() => {}));
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "SYNC_NOW") return;
  upload().then(() => reply(true));
  return true;
});
