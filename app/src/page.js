// メイク表のページ（リポジトリの index.html）を app://meiku/ で出す。
// 住所が変わると localStorage（店の表）が見えなくなるので、"app://meiku" は変えない
const { app, protocol } = require("electron");
const fs = require("fs"), path = require("path");
const ORIGIN = "app://meiku";
const root = fs.existsSync(path.join(__dirname, "..", "page")) ? path.join(__dirname, "..", "page") : path.join(__dirname, "..", ".."); // 後ろは npm start のとき
const TYPE = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".pdf": "application/pdf" };
const temp = new Map(); // 印刷する紙："/print/1.html" など → 中身

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
function serve() {
  protocol.handle("app", (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    const send = (body) => new Response(body, { headers: { "content-type": TYPE[path.extname(p)] || TYPE[".html"], "cache-control": "no-store" } });
    try {
      if (temp.has(p)) return send(temp.get(p));
      // ページは、拡張機能があるかを <html> の印で見る。最初の script より前に要るので、ここで付ける
      if (p === "/") return send(fs.readFileSync(path.join(root, "index.html"), "utf8").replace("<html ", '<html data-tms-ext="2" data-tms-ext-ver="3.2" '));
      if (/^\/icons\/[\w.-]+$/.test(p)) return send(fs.readFileSync(path.join(root, p)));
      if (/^\/ui\/[\w.-]+$/.test(p)) return send(fs.readFileSync(path.join(__dirname, p)));
    } catch (e) {}
    return new Response("", { status: 404 });
  });
}
module.exports = { ORIGIN, serve, temp };
