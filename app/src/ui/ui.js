const $ = (id) => document.getElementById(id), EUI = "cubic-bezier(.3,.75,.1,1)";
let S = null, LIVE = false;
const calm = () => !LIVE || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dt = (s) => new Date(s + "T00:00:00");
const md = (s) => { const d = dt(s); return `${d.getMonth() + 1}/${d.getDate()}（${"日月火水木金土"[d.getDay()]}）`; };
const hm = (t) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const mdhm = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${hm(t)}`; };

function rollTo(e, text) { // 数が変わったとき：旧い数が上に消え、新しい数が下から入る
  text = String(text);
  if (e._want === text || (e._want === undefined && e.textContent === text)) return;
  e._want = text;
  if (calm()) { if (e._ro) { e._ro.cancel(); e._ro = null; } e.textContent = text; return; }
  if (e._ro && e._ro.out) return;
  if (e._ro) e._ro.cancel();
  const o = e.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-5px)" }], { duration: 110, easing: "ease-in", fill: "forwards" });
  o.out = true; e._ro = o;
  o.onfinish = () => { if (e._ro !== o) return; e.textContent = e._want; o.cancel(); e._ro = e.animate([{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EUI }); };
}
function reveal(e, show) { // 部屋番号の展開・収納
  const h0 = e.hidden ? 0 : e.getBoundingClientRect().height;
  if (e._rv) { e._rv.cancel(); e._rv = null; }
  if (calm()) { e.hidden = !show; return; }
  e.hidden = false; e.style.overflow = "hidden";
  const H = e.getBoundingClientRect().height, c = getComputedStyle(e), at = (k, h) => ({ height: h + "px", opacity: k, paddingTop: k * parseFloat(c.paddingTop) + "px", paddingBottom: k * parseFloat(c.paddingBottom) + "px" });
  const a = e.animate([at(H ? h0 / H : 0, h0), at(show ? 1 : 0, show ? H : 0)], { duration: show ? 360 : 220, easing: EUI, fill: "forwards" });
  e._rv = a; a.onfinish = () => { if (e._rv !== a) return; e._rv = null; e.hidden = !show; e.style.overflow = ""; a.cancel(); };
}

// ---- 14日間
const rows = new Map();
function dayRow(d) {
  const li = el("li"), b = el("button"), more = el("div", "more");
  const x = { li, b, more, key: "", day: el("span", { 0: "sun", 6: "sat" }[dt(d).getDay()], md(d)), cell: el("span"), bar: el("div", "bar"), n: el("span", "n") };
  b.type = "button"; b.setAttribute("aria-expanded", "false"); more.hidden = true;
  x.cell.append(x.bar); b.append(x.day, x.cell, x.n); li.append(b, more);
  b.addEventListener("click", () => { const on = b.getAttribute("aria-expanded") !== "true"; b.setAttribute("aria-expanded", on); reveal(more, on); });
  return x;
}
function drawDays() {
  const max = Math.max(1, ...S.days.map((x) => (x.o ? x.o.n : 0))), keep = new Set(S.days.map((x) => x.d));
  for (const [d, x] of rows) if (!keep.has(d)) { x.li.remove(); rows.delete(d); }
  for (const { d, o } of S.days) {
    let x = rows.get(d);
    if (!x) { x = dayRow(d); rows.set(d, x); $("days").append(x.li); }
    const none = !o;
    x.b.disabled = none || !o.n; x.cell.hidden = none; x.n.classList.toggle("none", none);
    x.n.textContent = none ? "データなし" : o.n;
    x.bar.style.setProperty("--w", none ? 0 : o.n / max); x.bar.style.setProperty("--n", none ? 1 : Math.max(1, o.n));
    if (x.b.disabled && !x.more.hidden) { x.b.setAttribute("aria-expanded", "false"); x.more.hidden = true; }
    const key = o ? o.rooms.join() + "/" + o.noRoom + JSON.stringify(o.types) : "";
    if (key === x.key) continue;
    x.key = key;
    const r = el("div", "rooms"), t = el("div", "ty");
    if (o) { for (const no of o.rooms) r.append(el("span", "", no)); if (o.noRoom) r.append(el("span", "nr", `部屋未定 ${o.noRoom}`)); types(t, o); }
    x.more.replaceChildren(r, t);
  }
}
function types(box, o) { box.replaceChildren(...(o ? Object.entries(o.types).sort((a, b) => b[1] - a[1]).map(([k, n]) => el("span", "", `${k} ${n}`)) : [])); }

function logText(x) {
  if (x.k === "read") return x.s === "ok" ? [`${x.auto ? "自動" : "手動"}で読み取り　${x.n}日分`] : x.s === "login" ? ["TMSのログイン切れ", 1] : [`読み取り失敗${x.e ? "　" + x.e : ""}`, 1];
  return { login: ["ログイン"], logout: ["ログアウト"], update: [`更新　${x.from} → ${x.to}`], rollback: [`前の版に戻した　${x.from} → ${x.to}`],
    rescue: [`起動できず自動で入れ替え　${x.from} → ${x.to}`, 1], crash: [`異常終了　${x.v}　${x.e}`, 1] }[x.k] || [x.k];
}
let logKey = "";
function drawAdmin() {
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
function draw(s) {
  S = s;
  const st = s.st, p = s.prog;
  $("at").textContent = st.okAt ? "最終取込 " + (new Date(st.okAt).toDateString() === new Date().toDateString() ? hm(st.okAt) : mdhm(st.okAt)) : "";
  $("read").textContent = p ? (p.n ? `${p.i}/${p.n}` : "読込中") : "データ更新"; $("read").disabled = !!p;
  $("warn").hidden = !s.bad; $("warn").textContent = st.state === "login" ? "TMSのログインが切れています" : "TMSを読めていません";
  for (const i of [0, 1]) {
    const { d, o } = s.days[i];
    $("d" + i).textContent = (i ? "明日 " : "今日 ") + md(d);
    $("n" + i).parentElement.classList.toggle("none", !o); rollTo($("n" + i), o ? o.n : "データなし"); types($("t" + i), o);
  }
  drawDays(); drawAdmin();
  if (!LIVE) requestAnimationFrame(() => requestAnimationFrame(() => { LIVE = true; document.documentElement.classList.remove("still"); }));
}

// ---- 管理（SPIを続けて5回）。もう一度押すまで実行しないボタンは data-sure
const ad = $("admin");
let taps = [];
$("spi").addEventListener("click", () => { const t = Date.now(); taps = taps.filter((x) => t - x < 3000).concat(t); if (taps.length >= 5) { taps = []; ad.removeAttribute("data-closing"); if (!ad.open) ad.showModal(); } });
async function closeAdmin() {
  if (!ad.open || ad.hasAttribute("data-closing")) return;
  unsure(); ad.setAttribute("data-closing", "");
  await Promise.race([Promise.allSettled(ad.getAnimations().map((a) => a.finished)), new Promise((r) => setTimeout(r, 600))]);
  if (ad.hasAttribute("data-closing")) { ad.close(); ad.removeAttribute("data-closing"); }
}
let sure = null, sureT = 0;
function unsure() { clearTimeout(sureT); if (sure) { sure.classList.remove("sure"); sure.textContent = sure._label; sure = null; } }
ad.addEventListener("cancel", (e) => { e.preventDefault(); closeAdmin(); });
$("adClose").addEventListener("click", closeAdmin);
ad.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return unsure();
  if (b.dataset.sure && sure !== b) { unsure(); sure = b; b._label = b.textContent; b.textContent = b.dataset.sure; b.classList.add("sure"); sureT = setTimeout(unsure, 4000); return; }
  unsure(); api.act(b.dataset.act);
});
$("read").addEventListener("click", () => api.act("read"));
api.onHide(() => { unsure(); ad.removeAttribute("data-closing"); if (ad.open) ad.close(); }); // 画面を閉じたら、管理も閉じる
api.onState(draw);
api.get().then(draw);
