// TMS アカウントの設定画面。保存したパスワードは画面に戻さない
const $ = (id) => document.getElementById(id);
const when = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
let busy = false;

function say(text, cls) { $("state").textContent = text; $("state").className = "state " + (cls || ""); $("state").hidden = !text; }
function result(m) { // 最後の結果（acct）を言葉にする
  if (m.err === "form") return say("ログイン画面の形が違うため、自動で入れません", "ng");
  if (m.err === "reject") return say(m.fails >= 2 ? "ログインできません。IDとパスワードを入れ直してください" : "ログインできませんでした。もう一度だけ試します", "ng");
  if (m.okAt) return say(when(m.okAt) + " ログインしました", "ok");
  say(m.now ? "保存しました。次にログインが切れたら使います" : "保存しました", "ok");
}
async function show() {
  const m = (await chrome.storage.local.get("acct")).acct, a = m && await Account.load().catch(() => null);
  $("saved").hidden = !a; $("form").hidden = !!a; $("cancel").hidden = true;
  $("who").textContent = a ? a.id : "";
  $("del").textContent = "削除"; $("del").classList.remove("sure");
  if (a) result(m); else say("");
}
function hidePw() { $("pw").type = "password"; $("eye").textContent = "表示"; $("eye").setAttribute("aria-pressed", "false"); }

$("eye").onclick = () => {
  const on = $("pw").type === "password";
  $("pw").type = on ? "text" : "password"; $("eye").textContent = on ? "隠す" : "表示"; $("eye").setAttribute("aria-pressed", String(on));
};
$("form").onsubmit = async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true; $("save").disabled = $("cancel").disabled = true; say("ログインしています");
  try {
    await Account.save($("id").value.trim(), $("pw").value);
    $("form").reset(); hidePw();
    const r = await chrome.runtime.sendMessage({ type: "LOGIN_TEST" });
    await show();
    if (r === "net") say("保存しました。TMSにつながりませんでした", "ng");
  } catch (err) { await show(); say("保存できませんでした", "ng"); } finally { busy = false; $("save").disabled = $("cancel").disabled = false; }
};
$("edit").onclick = () => { $("id").value = $("who").textContent; $("saved").hidden = true; $("form").hidden = false; $("cancel").hidden = false; say(""); $("pw").focus(); };
$("cancel").onclick = () => { $("form").reset(); hidePw(); show(); };
$("del").onclick = async () => { // 2回押すと消える
  if (!$("del").classList.contains("sure")) { $("del").classList.add("sure"); $("del").textContent = "本当に削除"; return; }
  await Account.remove(); await show(); $("id").focus();
};
// 最後に読めた方法（新しい読み方が本物の TMS で動いているか、ここで確かめられる）
async function showHid() {
  const { hid: h, trail: tr } = await chrome.storage.local.get(["hid", "trail"]);
  $("hidSec").hidden = !(h && h.how) && !tr;
  $("hidState").classList.toggle("ng", !!tr);
  if (tr) { $("hidState").textContent = when(tr.t) + " 読めませんでした　止まったところ：" + tr.s.join(" "); return; }
  if (h && h.how) $("hidState").textContent = when(h.howAt) + (h.how === "hidden" ? " ウィンドウなしで読みました" : " 今までの方法で読みました");
}
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.hid || c.trail)) showHid(); });
showHid();
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.acct && !busy && $("form").hidden) show(); });
show();
