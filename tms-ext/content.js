// メイク表のページ ⇄ 拡張機能 の中継
document.documentElement.dataset.tmsExt = "2";
document.documentElement.dataset.tmsExtVer = chrome.runtime.getManifest().version; // メイク表の右下に出す
window.addEventListener("message", (e) => {
  if (e.source !== window || !e.data || e.data.type !== "MAKEHYO_TMS_REQ") return;
  chrome.runtime.sendMessage({ type: "READ_TMS", days: e.data.days || 1, start: e.data.start }, (res) => {
    if (chrome.runtime.lastError) res = { ok: false, error: chrome.runtime.lastError.message };
    window.postMessage({ type: "MAKEHYO_TMS_RES", res }, "*");
  });
});
// 読み込みの進み具合（n日中 i日目）
chrome.runtime.onMessage.addListener((m) => {
  if (m && m.type === "TMS_PROGRESS") window.postMessage({ type: "MAKEHYO_TMS_PROG", i: m.i, n: m.n }, "*");
});
// 自動で読んでためてある一覧をページに渡す（since より新しい日だけ）
async function sendStore(since) {
  const all = await chrome.storage.local.get(null), days = {};
  for (const k in all) if (k.startsWith("d:") && all[k].at > since) days[k.slice(2)] = { at: all[k].at, rows: all[k].rows };
  window.postMessage({ type: "MAKEHYO_TMS_STORE", days, st: all.st || null, log: all.log || [] }, "*");
}
window.addEventListener("message", (e) => {
  if (e.source !== window || !e.data) return;
  if (e.data.type === "MAKEHYO_TMS_PULL") sendStore(e.data.since || 0).catch(() => {});
  if (e.data.type === "MAKEHYO_TMS_AUTO") chrome.runtime.sendMessage({ type: "AUTO_NOW" }).catch(() => {});
});
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.st) window.postMessage({ type: "MAKEHYO_TMS_NEW" }, "*"); });
// 端末の同期のつなぎ先をページに渡す（設定画面でつないだ・切ったら、開いているページにもすぐ伝える）
async function sendSync() {
  const { fb } = await chrome.storage.local.get("fb");
  window.postMessage({ type: "MAKEHYO_SYNC", fb: fb ? { db: fb.db, code: fb.code, was: fb.was || [] } : null }, location.origin);
}
// 連携のリンクが新しくなった（v4.1）：ページが受け取った新しいコードに替える。moved＝古いルールはもう貼らない（options-sync.js）。sent は残し、まだ送っていない一覧だけ送る
window.addEventListener("message", async (e) => {
  if (e.source !== window || !e.data || e.data.type !== "MAKEHYO_MOVED" || !/^[a-z0-9]{20,64}$/.test(e.data.to)) return;
  try {
    const { fb } = await chrome.storage.local.get("fb");
    if (!fb || fb.db !== e.data.db || fb.code !== e.data.from || (fb.moved && e.data.from === e.data.to)) return;
    await chrome.storage.local.set({ fb: { ...fb, code: e.data.to, err: "", moved: 1 } });
    chrome.runtime.sendMessage({ type: "SYNC_NOW" }).catch(() => {});
  } catch (x) {}
});
// この端末の番号と鍵（v4.8）：ページを開いていない間にリンクが新しくなっても、拡張が自分で新しいコードを受け取れるように（sync.js の follow）
window.addEventListener("message", async (e) => {
  const m = e.data;
  if (e.source !== window || !m || m.type !== "MAKEHYO_KEY" || typeof m.id !== "string" || !m.j || m.j.kty !== "EC") return;
  try {
    const { fb, dk } = await chrome.storage.local.get(["fb", "dk"]);
    if (!fb || fb.db !== m.db || fb.code !== m.code || (dk && dk.db === m.db && dk.id === m.id && dk.j.d === m.j.d)) return;
    await chrome.storage.local.set({ dk: { db: m.db, id: m.id, j: m.j } });
  } catch (x) {}
});
window.addEventListener("message", (e) => { if (e.source === window && e.data && e.data.type === "MAKEHYO_SYNC_ASK") sendSync().catch(() => {}); });
chrome.storage.onChanged.addListener((c, area) => {
  if (area !== "local" || !c.fb) return;
  const k = (x) => (x ? x.db + "/" + x.code : "");
  if (k(c.fb.oldValue) !== k(c.fb.newValue)) sendSync().catch(() => {});
});
