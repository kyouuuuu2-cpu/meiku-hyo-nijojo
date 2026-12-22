// メイク表のページ用。拡張機能（tms-ext/content.js）と同じ MAKEHYO_* のやり取りをして、ページからは拡張機能があるのと同じに見えるようにする
const { contextBridge, ipcRenderer } = require("electron");
const version = (process.argv.find((x) => x.startsWith("--app-version=")) || "").split("=")[1] || "";
contextBridge.exposeInMainWorld("appApi", {
  version,
  print: (html) => ipcRenderer.send("print", html),
  admin: () => ipcRenderer.send("admin")
});
// Windows の Electron では、alert・confirm のあと入力欄に文字が入らなくなることがある。プログラムの側で出して、画面に戻す
contextBridge.executeInMainWorld({
  func: (say) => { window.alert = (m) => { say(String(m), false); }; window.confirm = (m) => say(String(m), true); },
  args: [(m, ask) => ipcRenderer.sendSync("say", m, ask)]
});
const post = (m) => window.postMessage(m, "*");
window.addEventListener("message", async (e) => {
  if (e.source !== window || !e.data) return;
  const m = e.data;
  if (m.type === "MAKEHYO_TMS_REQ") post({ type: "MAKEHYO_TMS_RES", res: await ipcRenderer.invoke("tms-read", m.start, m.days).catch((x) => ({ ok: false, error: String(x) })) });
  if (m.type === "MAKEHYO_TMS_PULL") post({ type: "MAKEHYO_TMS_STORE", ...(await ipcRenderer.invoke("tms-store", m.since || 0)) });
  if (m.type === "MAKEHYO_TMS_AUTO") ipcRenderer.send("tms-auto");
});
ipcRenderer.on("prog", (e, i, n) => post({ type: "MAKEHYO_TMS_PROG", i, n }));
ipcRenderer.on("new", () => post({ type: "MAKEHYO_TMS_NEW" }));
