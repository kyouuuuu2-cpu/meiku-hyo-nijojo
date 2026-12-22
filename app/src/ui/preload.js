// 「管理」と「印刷」の窓用
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("api", {
  get: () => ipcRenderer.invoke("get"),
  act: (name) => ipcRenderer.invoke("act", name),
  onState: (f) => ipcRenderer.on("state", (e, s) => f(s)),
  printers: () => ipcRenderer.invoke("printers"),
  print: (o) => ipcRenderer.invoke("print-go", o),
  close: () => window.close()
});
