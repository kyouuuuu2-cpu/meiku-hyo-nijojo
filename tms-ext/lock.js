// 設定画面の入口。PIN が合うまで、設定の中身（アカウント・連携コード・QR）は読みこまないし、画面にも出さない。
// 開けた印は残さない：タブを読み直す・5分さわらない、で、また PIN から
const LOCK_MS = 5 * 60e3;
const inside = ["qrcode.js", "sync.js", "account.js", "options.js", "options-sync.js"]; // この順に動かす
const pin = document.getElementById("pin"), pinNg = document.getElementById("pinNg");

function tryPin(done) { // done＝Enter を押した。3けた入れたら、押さなくても確かめる
  const v = pin.value.normalize("NFKC").trim(); // 全角の９９９でもよい
  if (v === PIN) return unlock();
  if (!done && v.length < PIN.length) { pinNg.hidden = true; pin.removeAttribute("aria-invalid"); return; }
  pin.value = ""; pinNg.hidden = false; pin.setAttribute("aria-invalid", "true"); pin.focus();
}
let opened = false;
function unlock() {
  if (opened) return;
  opened = true;
  document.getElementById("lock").remove();
  document.getElementById("all").hidden = false;
  for (const src of inside) { const s = document.createElement("script"); s.src = src; s.async = false; document.body.append(s); }
  let t;
  const again = () => { clearTimeout(t); t = setTimeout(() => location.reload(), LOCK_MS); };
  for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, again, { passive: true });
  again();
}
pin.addEventListener("input", (e) => { if (!e.isComposing) tryPin(false); });
pin.addEventListener("compositionend", () => tryPin(false)); // 日本語入力のまま打ったときは、確定してから確かめる
document.getElementById("lock").addEventListener("submit", (e) => { e.preventDefault(); tryPin(true); });
