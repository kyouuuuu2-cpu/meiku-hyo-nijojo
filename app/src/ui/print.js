const $ = (id) => document.getElementById(id), btns = [$("go"), $("sys")];
$("paper").src = new URLSearchParams(location.search).get("pdf") + "#toolbar=0&navpanes=0&view=Fit";
api.printers().then(({ list, last }) => {
  $("p").append(...list.map((p) => { const o = new Option(p.label, p.name); o.defaultSelected = o.selected = p.name === last || (p.def && !list.some((q) => q.name === last)); return o; }));
  $("go").disabled = !list.length;
  if (list.length) $("go").focus(); else $("err").textContent = "プリンターが見つかりません";
});
async function go(o) {
  $("err").textContent = ""; for (const b of btns) b.disabled = true;
  const why = await api.print(o);
  for (const b of btns) b.disabled = false;
  if (why) $("err").textContent = "印刷できませんでした（" + why + "）";
}
$("f").addEventListener("submit", (e) => { e.preventDefault(); go({ name: $("p").value, copies: +$("c").value }); });
$("sys").addEventListener("click", () => go({ system: true }));
$("x").addEventListener("click", () => api.close());
addEventListener("keydown", (e) => { if (e.key === "Escape") api.close(); });
