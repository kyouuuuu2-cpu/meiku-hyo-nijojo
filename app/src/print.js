// 印刷：ページから渡された紙（index.html と同じCSS・@media print）を見えない窓に開き、
// 見本（PDF）とプリンターを選ぶ画面を出してから印刷する。Electron の window.print() には見本が出ないため
const { BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { ORIGIN, temp } = require("./page");
const { readJson, writeJson } = require("./files");
let n = 0, cur = null; // {sheet, win}

async function open(parent, html, onError) {
  if (cur) { if (!cur.win.isDestroyed()) cur.win.close(); }
  const id = ++n, paper = `/print/${id}.html`, pdf = `/print/${id}.pdf`;
  temp.set(paper, html);
  const sheet = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
  const clean = () => { temp.delete(paper); temp.delete(pdf); if (!sheet.isDestroyed()) sheet.destroy(); };
  try {
    await sheet.loadURL(ORIGIN + paper);
    temp.set(pdf, await sheet.webContents.printToPDF({ preferCSSPageSize: true, printBackground: false }));
    const win = new BrowserWindow({ parent, modal: true, width: 900, height: Math.min(860, Math.max(560, parent.getBounds().height)), title: "印刷", autoHideMenuBar: true, minimizable: false, backgroundColor: "#F2F2EF",
      webPreferences: { preload: path.join(__dirname, "ui", "preload.js"), sandbox: true, contextIsolation: true, plugins: true } });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    const me = cur = { sheet, win };
    win.on("closed", () => { clean(); if (cur === me) cur = null; if (!parent.isDestroyed()) parent.focus(); });
    await win.loadURL(`${ORIGIN}/ui/print.html?pdf=${pdf}`);
  } catch (e) { clean(); onError(e); }
}
function setup() {
  ipcMain.handle("printers", async () => cur ? { list: (await cur.sheet.webContents.getPrintersAsync()).map((p) => ({ name: p.name, label: p.displayName || p.name, def: !!p.isDefault })), last: readJson("print.json", {}).name || "" } : { list: [], last: "" });
  // {name, copies} で選んだプリンターにそのまま、{system:true} なら Windows の印刷画面を出す。返り値は "" か失敗の理由
  ipcMain.handle("print-go", (e, o) => new Promise((done) => {
    if (!cur) return done("closed");
    const { win, sheet } = cur;
    sheet.webContents.print({
      silent: !o.system, printBackground: false, pageSize: "A4", margins: { marginType: "default" },
      ...(o.system ? {} : { deviceName: String(o.name), copies: Math.min(20, Math.max(1, Math.round(o.copies) || 1)) })
    }, (ok, why) => {
      if (ok && !o.system) writeJson("print.json", { name: o.name });
      done(ok || /cancel/i.test(why) ? "" : why || "failed");
      if (ok && !win.isDestroyed()) win.close();
    });
  }));
}
module.exports = { open, setup };
