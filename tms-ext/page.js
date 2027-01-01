// TMS のページの中で動く関数。タブでは background.js が executeScript で入れ、見えないページ（hidden.html）の枠では
// このファイルが content script として動き、hidden.js の頼みで呼ぶ。ふだん人が開く TMS のタブでは何もしない。
// どの関数も、外の変数を使わずそれだけで動くように書く（executeScript で中身だけ渡るため）
(() => {
  const up = typeof window === "object" && window !== window.top && location.ancestorOrigins && location.ancestorOrigins[0] || "";
  if (typeof window === "object" && !up.startsWith("chrome-extension://")) return;

  // TMSのページの中で動く関数（画面の表を読むだけ）。部屋番号・何泊目/何泊・部屋タイプと、隠れ連泊を見つけるためのお名前（w）
  // w は background.js の pairNames が前後の日とくらべたら、すぐ捨てる。保存も送信もしない。nc＝お名前の列（分かっていれば）
  // 最小化したウィンドウでは setTimeout が1秒に1回まで遅くされるので、時間で待たずに
  // 「TMSの通信が終わった（jQuery の ajaxStop）」「画面が変わった（MutationObserver）」で次へ進む。setTimeout は保険だけ
  async function readInPage(want, nc) {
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
    // お名前の列：部屋番号より右で、半分より多い行に文字が2つ以上入っている、いちばん左の列
    const most = (l) => { const m = {}; for (const x of l) m[x] = (m[x] || 0) + 1; return +Object.keys(m).sort((a, b) => m[b] - m[a])[0]; };
    const nameCol = (l) => {
      const q = l.map((c) => c.findIndex((x) => /^\d{3}$/.test(x))).filter((i) => i >= 0);
      if (!q.length) return -1;
      for (let i = most(q) + 1; i < Math.max(...l.map((c) => c.length)); i++) {
        const t = l.map((c) => c[i] || "").filter((x) => /\p{L}.*\p{L}/su.test(x));
        if (t.length * 2 > l.length) return t.some((x) => /^\[|決済|^(Expedia|Booking\.com|Agoda)$/i.test(x)) ? -1 : i; // 支払い・予約元・プランの列に来たら、お名前はない
      }
      return -1;
    };
    const rd = () => { const all = [...document.querySelectorAll("tr.search_res_list")].map((tr) => [...tr.children].map((x) => x.textContent.trim())); if (!(nc > 0)) nc = nameCol(all); return all.map((c) => {
      return {
        w: nc > 0 ? c[nc] || "" : "",
        r: c.find((x) => /^\d{3}$/.test(x)) || "",
        n: c.find((x) => /^\d+\/\d+$/.test(x)) || "",
        t: ((c.find((x) => /\[.+?\]/.test(x)) || "").match(/\[(.+?)\]/) || [])[1] || ""
      };
    }); };
    if (location.pathname.indexOf("/lgn") === 0) return { ok: false, error: "login" };
    await waitEl("#status_resv", 10000);
    const b1 = document.querySelector("#status_resv"), b2 = document.querySelector("#status_cin");
    if (!b1 || !b2) return { ok: false, error: "RESV / C/IN が見つかりません（TMSの画面が変わったかもしれません）" };
    await wt();
    await clickWait(b1); const A = rd();
    await clickWait(b2); const B = rd().map((x) => Object.assign(x, { c: 1 })); // c＝チェックイン済み
    const d = ($ && $("input[name='current_date']").val()) || want || "";
    return { ok: true, d, nc, rows: A.concat(B).filter((x) => x.n) };
  }

  // ログイン画面の中で動く関数。形がはっきりしないとき（欄が多い・見つからない）は何も送らない
  // 本物（2027-01-01 に陳さんが保存した画面）：form がなく、パスワードの欄も type="text"（name="password"）、ボタンは字のない input[type=button]（name="login_button"）
  async function fillLogin(id, pw, tms) {
    const vis = (e) => e.getClientRects().length > 0 && !e.disabled;
    const isText = (e) => vis(e) && !e.readOnly && ["text", "email", "tel", "number"].includes(e.type);
    const pws = () => {
      const l = [...document.querySelectorAll("input")], a = l.filter((e) => vis(e) && e.type === "password");
      return a.length ? a : l.filter((e) => isText(e) && /pass|pwd/i.test(e.name + " " + e.id));
    };
    if (!pws().length) await new Promise((r) => {
      const mo = new MutationObserver(() => { if (pws().length) fin(); }), t = setTimeout(() => fin(), 10000);
      const fin = () => { mo.disconnect(); clearTimeout(t); r(); };
      mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
    });
    if (location.origin !== tms || pws().length !== 1) return "form1";
    const wake = (e) => { for (const t of ["focusin", "focus"]) e.dispatchEvent(new FocusEvent(t, { bubbles: t === "focusin" })); }; // さわったときに欄を作りかえる画面のため
    wake(pws()[0]);
    if (pws().length !== 1) return "form2";
    const p = pws()[0], box = p.form || document;
    if (p.form && new URL(p.form.getAttribute("action") || "", location.href).origin !== tms) return "form3"; // ほかの住所には送らない
    const texts = [...box.querySelectorAll("input")].filter((e) => e !== p && isText(e));
    const named = texts.filter((e) => /user|usr|login|lgn|account|mail|(^|[_-])id$/i.test(e.name + " " + e.id));
    const u = texts.length === 1 ? texts[0] : named.length === 1 ? named[0] : null;
    if (!u || texts.some((e) => e !== u && !e.value)) return "form4"; // 店コードなど、ほかにも入れる欄がある
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    wake(u);
    for (const [e, v] of [[u, id], [p, pw]]) {
      set.call(e, v);
      e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const say = (e) => (e.value || e.textContent || e.alt || "").replace(/\s+/g, "").toUpperCase();
    const btn = [...box.querySelectorAll("button,input[type=submit],input[type=image]")].find((e) => vis(e) && e.type !== "button" && e.type !== "reset") ||
      [...box.querySelectorAll("button,input[type=button],a,[role=button],[onclick]")].find((e) => vis(e) && (/^(LOGIN|SIGNIN|ログイン|ログインする)$/.test(say(e)) || (!say(e) && /login|lgn|signin/i.test(e.name + " " + e.id))));
    if (!btn && !p.form) return "form5";
    window.__spiSaid = ""; window.alert = (x) => { window.__spiSaid = String(x); }; window.confirm = () => false; // 裏のタブで止まらないように
    setTimeout(() => (btn ? btn.click() : p.form.requestSubmit()), 0); // 先にこの関数を返してから押す
    return "sent";
  }

  // トップページの「BOOKING SEARCH」を押す。本物は絵だけのボタンで、字がない（#bookingsearch_button。押すと /rsv/sch/ へ行くだけ。2027-01-01 に陳さんが保存した画面）
  function pressBooking() {
    const say = (e) => (e.value || e.textContent || "").replace(/\s+/g, " ").trim().toUpperCase();
    const b = document.querySelector("#bookingsearch_button") || [...document.querySelectorAll("a,button,input[type=button],input[type=submit],div,span,li,p")].filter((e) => say(e) === "BOOKING SEARCH").pop(); // いちばん内側
    if (!b) return false;
    window.open = (url) => { if (url) location.href = url; return window; }; // 新しいタブを出さない
    const link = b.closest("a[target],form[target]"); if (link) link.removeAttribute("target");
    setTimeout(() => b.click(), 0);
    return true;
  }

  function goTo(url) { setTimeout(() => { location.href = url; }, 0); return true; }

  // 一覧のボタン（RESV・C/IN）が出るまで待つ。n＝どこまで出ているか（1＝RESV、2＝C/IN、4＝ほかのページへ行く BOOKING SEARCH）
  async function listReady() {
    const n = () => (document.querySelector("#status_resv") ? 1 : 0) + (document.querySelector("#status_cin") ? 2 : 0);
    if (location.pathname.indexOf("/rsv/sch") === 0 && n() < 3) await new Promise((r) => {
      const mo = new MutationObserver(() => { if (n() === 3) fin(); }), t = setTimeout(() => fin(), 10000);
      const fin = () => { mo.disconnect(); clearTimeout(t); r(); };
      mo.observe(document.documentElement, { childList: true, subtree: true });
    });
    return { ok: n() === 3, n: n() + (document.querySelector("#bookingsearch_button") ? 4 : 0) };
  }

  const loginSaid = () => window.__spiSaid || ""; // ログインの画面が出した知らせ（なぜ入れなかったか）

  const fns = { loginSaid, readInPage, fillLogin, pressBooking, goTo, listReady };
  if (typeof window !== "object") { globalThis.TMS_PAGE = fns; return; } // background.js

  // 見えないページの枠の中：読み込みの様子を知らせ、頼まれた関数を動かして結果を返す
  const tell = (m) => window.parent.postMessage({ mk: 1, url: location.href, ...m }, up);
  tell({ ev: "start" });
  if (document.readyState === "complete") tell({ ev: "done" }); else window.addEventListener("load", () => tell({ ev: "done" }));
  window.addEventListener("pagehide", () => tell({ ev: "leave" }));
  window.addEventListener("message", async (e) => {
    if (e.source !== window.parent || e.origin !== up || !e.data || !Object.hasOwn(fns, e.data.fn)) return;
    let r = null;
    try { r = await fns[e.data.fn](...e.data.args); } catch (x) {}
    tell({ ev: "res", id: e.data.id, r });
  });
})();
