// tms-ext/background.js の readInPage と同じもの。TMSの画面が変わったら、使っている方を直す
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
module.exports = readInPage;
