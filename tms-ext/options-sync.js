// 端末の同期の設定。$ と when は options.js のもの
//   データベースのURLを入れる → コードを作ってルールを見せる → 貼り付けてもらって確かめる → QRコード
//   連携リンクを入れたときは、そのままつなぐ（パソコンを替えたとき）
let draft = null; // {db, code} まだ確かめていないつなぎ先

function sySay(text, cls) { $("syState").textContent = text; $("syState").className = "state " + (cls || ""); $("syState").hidden = !text; }
function syPane(id) { for (const x of ["syForm", "syRules", "syOn"]) $(x).hidden = x !== id; }
function drawQr(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  $("qr").innerHTML = `<svg viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${d}"/></svg>`;
}
function showRules(fb) { $("ruText").textContent = Sync.rules(fb.code); syPane("syRules"); }
async function syShow() {
  const { fb } = await chrome.storage.local.get("fb");
  $("syOff").textContent = "連携を切る"; $("syOff").classList.remove("sure");
  if (fb) {
    draft = null; drawQr(Sync.link(fb)); syPane("syOn");
    $("syShow").hidden = !!fb.moved; // リンクを新しくしたあとのルールは、メイク表の「つながっている端末」が作る
    if (fb.err === "bad") sySay("連携が切れています。このパソコンでアプリを開いてください", "ng");
    else if (fb.err) sySay("つながりません", "ng");
    else sySay(fb.okAt ? when(fb.okAt) + " つながりました" : "つながりました", "ok");
    return;
  }
  // ルールを貼っている途中で閉じても、同じコードで続けられる
  draft = (await chrome.storage.local.get("fbDraft")).fbDraft || null;
  sySay(""); if (draft) { $("ruDone").textContent = "公開したのでつなぐ"; showRules(draft); } else syPane("syForm");
}
async function syConnect(fb) {
  sySay("つないでいます");
  const r = await Sync.test(fb);
  if (r !== "ok") { sySay(r === "net" ? "つながりません。URLとインターネットを確かめてください" : "まだつながりません。ルールを貼り付けて「公開」を押してください", "ng"); return false; }
  await chrome.storage.local.set({ fb: { db: fb.db, code: fb.code, okAt: Date.now() } });
  await chrome.storage.local.remove("fbDraft");
  await syShow();
  chrome.runtime.sendMessage({ type: "SYNC_NOW" }).catch(() => {}); // ためてある一覧をすぐ送る
  return true;
}
$("syForm").onsubmit = async (e) => {
  e.preventDefault();
  const c = Sync.parse($("syIn").value);
  $("syIn").setAttribute("aria-invalid", String(!c));
  if (!c) { sySay("URLが正しくありません", "ng"); $("syIn").focus(); return; }
  if (c.code) { if (await syConnect(c)) $("syForm").reset(); return; }
  draft = { db: c.db, code: Sync.newCode() };
  await chrome.storage.local.set({ fbDraft: draft });
  $("syForm").reset(); sySay(""); $("ruDone").textContent = "公開したのでつなぐ"; showRules(draft);
};
async function copy(btn, text, label) {
  try { await navigator.clipboard.writeText(text); btn.textContent = "コピーしました"; } catch (e) { btn.textContent = "コピーできません"; }
  setTimeout(() => { btn.textContent = label; }, 2500);
}
$("ruCopy").onclick = () => copy($("ruCopy"), $("ruText").textContent, "ルールをコピー");
$("ruDone").onclick = async () => { if (draft) await syConnect(draft); else await syShow(); };
$("ruBack").onclick = async () => { if (draft) await chrome.storage.local.remove("fbDraft"); await syShow(); };
$("syCopy").onclick = async () => copy($("syCopy"), Sync.link((await chrome.storage.local.get("fb")).fb), "リンクをコピー");
$("syShow").onclick = async () => { $("ruDone").textContent = "確かめる"; showRules((await chrome.storage.local.get("fb")).fb); };
$("syOff").onclick = async () => { // 2回押すと切れる。サーバーのデータは消えない
  if (!$("syOff").classList.contains("sure")) { $("syOff").classList.add("sure"); $("syOff").textContent = "本当に切る"; return; }
  await chrome.storage.local.remove(["fb", "dk"]); await syShow();
};
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.fb && !$("syOn").hidden) syShow(); });
syShow();
