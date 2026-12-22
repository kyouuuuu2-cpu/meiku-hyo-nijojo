const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const hm = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const mdhm = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${hm(t)}`; };

function logText(x) {
  if (x.k === "read") return x.s === "ok" ? [`${x.auto ? "自動" : "手動"}で読み取り　${x.n}日分　${x.rows ?? "?"}件`] : x.s === "login" ? ["TMSのログイン切れ", 1] : [`読み取り失敗${x.e ? "　" + x.e : ""}`, 1];
  return { login: ["ログイン"], logout: ["ログアウト"], update: [`更新　${x.from} → ${x.to}`], rollback: [`前の版に戻した　${x.from} → ${x.to}`],
    rescue: [`起動できず自動で入れ替え　${x.from} → ${x.to}`, 1], crash: [`異常終了　${x.v}　${x.e}`, 1] }[x.k] || [x.k];
}
let logKey = "";
function draw(S) {
  const st = S.st, u = S.up;
  $("aTms").textContent = st.state === "ok" ? `ログイン中　次は ${hm(S.nextAt)}` : st.state === "login" ? "ログインしていません" : st.state === "fail" ? `読み取り失敗　次は ${hm(S.nextAt)}` : "まだ読んでいません";
  $("aVer").textContent = `版 ${S.version}` + ({ checking: "　確認中", ready: `　${u.version} を入れられます`, installing: `　${u.version} に入れ替え中`, error: `　失敗：${u.err}` }[u.phase] || "");
  $("bUp").textContent = u.phase === "ready" ? "更新して再起動" : "更新を確認";
  $("bUp").disabled = !S.canUpdate || u.phase === "checking" || u.phase === "installing";
  $("aPrev").textContent = S.previous ? `前の版 ${S.previous}` : "前の版はまだありません";
  $("bBack").disabled = !S.canUpdate || !S.previous || u.phase === "installing";
  const k = S.log.length ? S.log.length + "/" + S.log.at(-1).t : "";
  if (k === logKey) return;
  logKey = k;
  $("log").replaceChildren(...[...S.log].reverse().map((x) => { const li = el("li"), [t, ng] = logText(x); li.append(el("time", "", mdhm(x.t)), el("span", ng ? "ng" : "", t)); return li; }));
}

// data-sure のあるボタンは、もう一度押すまで実行しない
let sure = null, sureT = 0;
function unsure() { clearTimeout(sureT); if (sure) { sure.classList.remove("sure"); sure.textContent = sure._label; sure = null; } }
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return unsure();
  if (b.dataset.sure && sure !== b) { unsure(); sure = b; b._label = b.textContent; b.textContent = b.dataset.sure; b.classList.add("sure"); sureT = setTimeout(unsure, 4000); return; }
  unsure(); api.act(b.dataset.act);
});
api.onState(draw);
api.get().then(draw);
