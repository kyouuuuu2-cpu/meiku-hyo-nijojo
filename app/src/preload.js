const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  get: () => ipcRenderer.invoke("get"),
  act: (name) => ipcRenderer.invoke("act", name),
  onState: (f) => ipcRenderer.on("state", (e, s) => f(s)),
  onHide: (f) => ipcRenderer.on("hidden", () => f())
});
