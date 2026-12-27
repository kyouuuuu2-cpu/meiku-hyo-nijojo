// 見えないページ（offscreen の hidden.html）を開いて、その中の枠（iframe）で TMS を読む。ウィンドウもタブも出ない。
// 枠は "h0"・"h1"… と呼び、background.js はタブの番号と同じように使う
const Hidden = (() => {
  const FRAME_RULE = 2; // TMS が枠の中の表示を断っていても開けるようにする。タブではないページ（-1）だけ。人が開く TMS には効かない
  const send = async (m) => {
    const r = await chrome.runtime.sendMessage({ to: "hidden", ...m });
    if (!r || r.err) throw new Error(r && r.err || "hidden");
    return r.v;
  };
  const close = async () => {
    await chrome.offscreen.closeDocument().catch(() => {}); // 開いていないとき
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [FRAME_RULE] }).catch(() => {});
  };
  return {
    is: (id) => typeof id === "string",
    async open(n) {
      await close(); // 前の読み取りが途中で切れて残ったもの
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [FRAME_RULE], addRules: [{
        id: FRAME_RULE, priority: 1,
        action: { type: "modifyHeaders", responseHeaders: ["x-frame-options", "content-security-policy"].map((header) => ({ header, operation: "remove" })) },
        condition: { tabIds: [-1], requestDomains: ["v4.tms.ninehours.co.jp"], resourceTypes: ["sub_frame"] }
      }] });
      await chrome.offscreen.createDocument({ url: "hidden.html", reasons: ["DOM_SCRAPING"], justification: "TMSの予約一覧を、ウィンドウを出さずに読むため" });
      return Array.from({ length: n }, (_, i) => "h" + i);
    },
    async openBak() { // バックアップのファイルを作るとき（backup.js）。TMS は開かない
      await close();
      await chrome.offscreen.createDocument({ url: "hidden.html", reasons: ["BLOBS"], justification: "記録のバックアップのファイルを作るため" });
    },
    bak: (o) => send({ op: "bak", ...o }),
    close,
    go: (id, url) => send({ op: "go", id, url }),
    info: (id) => send({ op: "info", id }),
    run: (id, fn, args) => send({ op: "run", id, fn, args }),
    next(id, ms) { const p = send({ op: "next", id, ms }).catch(() => {}); p.stop = () => {}; return p; } // 次のページの読み込みが終わるまで
  };
})();
