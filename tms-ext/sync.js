// 端末の同期（Firebase Realtime Database）。background.js と options.js で使う。
//   chrome.storage.local の "fb" = {db:"xxx.asia-southeast1.firebasedatabase.app", code:"連携コード", okAt, err:"bad"|"net"}
//   コードはこのファイルにもリポジトリにも書かない。データの形はメイク表 index.html の「端末の間の同期」を見る
const Sync = (() => {
  const hostOk = (h) => /^[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)$/.test(h);
  const url = (fb, p) => `https://${fb.db}/s/${fb.code}/${p}.json`;
  return {
    // データベースのURL・連携リンク・「db/コード」のどれでも。コードがなければ {db} だけ
    parse(s) {
      const t = String(s || "").trim().replace(/^.*#join=/, "").replace(/^https:\/\//, "").replace(/\/+$/, "");
      const m = t.match(/^([a-z0-9.-]+)(?:\/([a-z0-9]{20,64}))?$/);
      return m && hostOk(m[1]) ? { db: m[1], code: m[2] || "" } : null;
    },
    newCode() { // 32文字から24文字＝120ビット。見まちがえやすい 0 1 l o は使わない
      return [...crypto.getRandomValues(new Uint8Array(24))].map((x) => "abcdefghijkmnpqrstuvwxyz23456789"[x & 31]).join("");
    },
    link: (fb) => `${PAGE}#join=${fb.db}/${fb.code}`,
    // Firebase の「ルール」に貼るもの。コードを知っている端末だけが読み書きできる。
    // log（操作ログ用、まだ使わない）は足すだけで、書きかえられない。消せるのは90日より前の分だけ。p は引継の写真（ページの fbRules と同じ文。変えるときは両方）
    rules(code) {
      const ok = `$code === '${code}'`;
      return JSON.stringify({ rules: { s: { $code: { ".read": ok,
        d: { $sec: { $key: { ".write": ok } } },
        log: { $id: { ".write": `${ok} && (!data.exists() || (!newData.exists() && data.child('t').val() < now - 7776000000))`, ".validate": "newData.child('t').val() === now" } },
        p: { $id: { ".write": ok, ".validate": "newData.child('f').isString() && newData.child('f').val().length < 3000000" } } } } } }, null, 2);
    },
    async test(fb) { // "ok" / "bad"（ルールがまだ・コード違い） / "net"
      try {
        const r = await fetch(url(fb, "d/meta"), { cache: "no-store", signal: AbortSignal.timeout(15000) });
        return r.ok ? "ok" : r.status === 401 || r.status === 403 ? "bad" : "net";
      } catch (e) { return "net"; }
    },
    // スマホからの読み取りの頼み（形は index.html の「スマホから読み取りを頼む」）。{ask, st, now:サーバーの時刻} か null
    async asked() {
      const { fb } = await chrome.storage.local.get("fb");
      if (!fb) return null;
      try {
        const r = await fetch(url(fb, "d/rq"), { cache: "no-store", signal: AbortSignal.timeout(15000) });
        return r.ok ? { ...await r.json(), now: Date.parse(r.headers.get("date")) || Date.now() } : null;
      } catch (e) { return null; }
    },
    // 読み取りの様子を知らせる。s＝"run"|"ok"|"login"|"fail"、q＝最後に受けた頼みの時刻
    async tell(s) {
      const { fb, rqAt } = await chrome.storage.local.get(["fb", "rqAt"]);
      if (!fb) return;
      await fetch(url(fb, "d/rq/st") + "?print=silent", { method: "PUT", body: JSON.stringify(JSON.stringify({ s, q: rqAt || 0, t: Date.now() })), signal: AbortSignal.timeout(15000) }).catch(() => {});
    },
    // ためてある TMS の一覧のうち、まだ送っていない分を送る。過ぎた日は送らない（ページが記録に移したあとなので）
    async upload(from) {
      const all = await chrome.storage.local.get(null), fb = all.fb;
      if (!fb) return;
      const sent = fb.sent || 0, body = {};
      let last = sent;
      for (const k in all) {
        if (!k.startsWith("d:") || k.slice(2) < from || all[k].at <= sent) continue;
        last = Math.max(last, all[k].at);
        body["tms/d/" + k.slice(2)] = JSON.stringify({ at: all[k].at, rows: all[k].rows.map((r) => ({ r: r.r || "", n: r.n || "", t: r.t || "", ...(r.h === undefined ? {} : { h: r.h }) })) }); // ページの fbFlat と同じ形
      }
      if (last === sent) return;
      const st = all.st || {};
      if (st.okAt) body["tms/at"] = st.okAt;
      if (st.fullAt) body["tms/a60"] = st.fullAt;
      let err = "net";
      try {
        const r = await fetch(url(fb, "d") + "?print=silent", { method: "PATCH", body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
        err = r.ok ? "" : r.status === 401 || r.status === 403 ? "bad" : "net";
      } catch (e) {}
      const now = (await chrome.storage.local.get("fb")).fb;
      if (!now || now.db !== fb.db || now.code !== fb.code) return; // 送っている間に設定が変わった
      await chrome.storage.local.set({ fb: err ? { ...now, err } : { ...now, err: "", sent: last, okAt: Date.now() } });
    }
  };
})();
