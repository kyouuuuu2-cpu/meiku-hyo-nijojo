// 見えないページの中身。hidden.js の頼みで枠を動かし、枠の中の page.js と話す
const TMS = "https://v4.tms.ninehours.co.jp";
// 見えないページは画面に描かれないので、枠の大きさが 0 のまま中に伝わらない（欄が「見えない」と判断される）。大きさを聞くと伝わる
const layout = (f) => { f.el.style.height = f.el.style.height === "900px" ? "901px" : "900px"; f.el.getBoundingClientRect(); };
const frames = new Map(); // "h0" → {el, url, status, wait:読み込みを待っている人, runs:返事を待っている頼み}
let seq = 0;

function frame(id) {
  let f = frames.get(id);
  if (f) return f;
  const el = document.createElement("iframe");
  el.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms"); // 外のページを動かす・窓を出す・alert で止まる、をさせない
  f = { el, url: "", status: "loading", wait: new Set(), runs: new Map() };
  // 開けなかったとき（つながらない・断られた）は page.js が動かない。少し待っても知らせがなければ、待つのをやめる
  el.addEventListener("load", () => { const s = f.seen; setTimeout(() => { if (!f.alive && f.seen === s) settle(f); }, 1000); });
  frames.set(id, f);
  return f;
}
function settle(f) { f.status = "complete"; for (const w of [...f.wait]) w(); }
function lost(f) { for (const r of f.runs.values()) r(null); f.runs.clear(); } // ページが変わったら、前の頼みの返事は来ない
function waitDone(f, ms) {
  return new Promise((ok) => {
    const fin = () => { f.wait.delete(fin); clearTimeout(t); ok(true); }, t = setTimeout(fin, ms);
    f.wait.add(fin);
  });
}

window.addEventListener("message", (e) => {
  const m = e.data, f = [...frames.values()].find((x) => x.el.contentWindow === e.source);
  if (!f || e.origin !== TMS || !m || m.mk !== 1) return;
  if (m.ev === "start") { lost(f); f.seen = ++seq; f.alive = true; f.url = m.url; f.status = "loading"; layout(f); }
  if (m.ev === "done" && f.alive) { // 前のページの知らせが遅れて来たものは捨てる
    f.url = m.url; layout(f); settle(f);
  }
  if (m.ev === "leave") { f.alive = false; f.status = "loading"; lost(f); }
  if (m.ev === "res" && f.runs.has(m.id)) { f.runs.get(m.id)(m.r); f.runs.delete(m.id); }
});

const ops = {
  go({ id, url }) {
    const f = frame(id), w = waitDone(f, 40000);
    f.alive = false; f.seen = ++seq; f.url = ""; f.status = "loading"; lost(f);
    f.el.src = url;
    if (!f.el.isConnected) document.body.append(f.el);
    return w;
  },
  info({ id }) { const f = frame(id); return { url: f.url, status: f.status }; },
  next({ id, ms }) { return waitDone(frame(id), ms); },
  run({ id, fn, args }) {
    const f = frame(id);
    if (!f.alive) return null;
    return new Promise((ok) => {
      const k = ++seq, t = setTimeout(() => { f.runs.delete(k); ok(null); }, 90000);
      f.runs.set(k, (r) => { clearTimeout(t); ok(r); });
      f.el.contentWindow.postMessage({ id: k, fn, args }, TMS);
    });
  }
};
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || m.to !== "hidden" || sender.id !== chrome.runtime.id || sender.tab || !Object.hasOwn(ops, m.op)) return;
  Promise.resolve(ops[m.op](m)).then((v) => reply({ v }), (e) => reply({ err: String(e && e.message || e) }));
  return true;
});
setInterval(() => chrome.runtime.sendMessage({ type: "HIDDEN_ALIVE" }).catch(() => {}), 20000); // 読んでいるあいだ、拡張の裏側が止まらないように
