// 端末の同期（Firebase Realtime Database）。background.js と options.js で使う。
//   chrome.storage.local の "fb" = {db:"xxx.asia-southeast1.firebasedatabase.app", code:"連携コード", okAt, err:"bad"|"net"}
//   コードはこのファイルにもリポジトリにも書かない。データの形はメイク表 index.html の「端末の間の同期」を見る
const Sync = (() => {
  const hostOk = (h) => /^[a-z0-9-]+\.(firebaseio\.com|[a-z0-9-]+\.firebasedatabase\.app)$/.test(h);
  const url = (fb, p) => `https://${fb.db}/s/${fb.code}/${p}.json`;
  // 読み書きを断られたとき（v4.8）：リンクが新しくなっていれば、メイク表を開かなくても、自分で新しいコードに替える。替えたら true
  //   "dk" = {db, id, j}：このパソコンのメイク表の端末の番号と秘密鍵（content.js が受け取る）。s/<古いコード>/mv の形は index.html の「リンクを新しくする」と同じ
  //   自分の分がないとき（この端末がはずされた・鍵をまだ受け取っていない）は、見に行くのを10分に1回にする（fb.mvAt）
  const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), EC = { name: "ECDH", namedCurve: "P-256" };
  async function follow(fb) {
    const { dk } = await chrome.storage.local.get("dk");
    let to = "", none = false;
    if (dk && dk.db === fb.db && Date.now() - (fb.mvAt || 0) > 600e3) try {
      const r = await fetch(url(fb, "mv"), { cache: "no-store", signal: AbortSignal.timeout(15000) }), x = r.ok ? await r.json() : null, o = x && x.k && x.k[dk.id];
      none = !!(x && x.k);
      if (o) {
        const prv = await crypto.subtle.importKey("jwk", dk.j, EC, false, ["deriveKey"]), pub = await crypto.subtle.importKey("raw", un64(x.e), EC, false, []);
        const key = await crypto.subtle.deriveKey({ name: "ECDH", public: pub }, prv, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
        const t = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(o.i) }, key, un64(o.c)));
        if (/^[a-z0-9]{20,64}$/.test(t)) to = t;
      }
    } catch (e) {}
    const now = (await chrome.storage.local.get("fb")).fb;
    if (!now || now.db !== fb.db || now.code !== fb.code) return !!now; // その間に、ページか設定画面が替えた
    if (to) await chrome.storage.local.set({ fb: { ...now, code: to, err: "", mvAt: 0, moved: 1, was: [...(now.was || []), fb.code].slice(-20) } });
    else if (none || now.err !== "bad") await chrome.storage.local.set({ fb: { ...now, err: "bad", ...(none ? { mvAt: Date.now() } : {}) } });
    return !!to;
  }
  const denied = (r) => r.status === 401 || r.status === 403;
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
    async asked(n = 0) {
      const { fb } = await chrome.storage.local.get("fb");
      if (!fb) return null;
      try {
        const r = await fetch(url(fb, "d/rq"), { cache: "no-store", signal: AbortSignal.timeout(15000) });
        if (denied(r)) return n < 20 && await follow(fb) ? this.asked(n + 1) : null; // 何回も替わっていたら、順にたどる
        if (r.ok && fb.err) { // また、つながった
          const now = (await chrome.storage.local.get("fb")).fb;
          if (now && now.db === fb.db && now.code === fb.code) await chrome.storage.local.set({ fb: { ...now, err: "", okAt: Date.now() } });
        }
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
        err = r.ok ? "" : denied(r) ? "bad" : "net";
      } catch (e) {}
      if (err === "bad" && await follow(fb)) return; // 新しいコードになると、background.js がもう一度送る
      const now = (await chrome.storage.local.get("fb")).fb;
      if (!now || now.db !== fb.db || now.code !== fb.code) return; // 送っている間に設定が変わった
      await chrome.storage.local.set({ fb: err ? { ...now, err } : { ...now, err: "", sent: last, okAt: Date.now() } });
    }
  };
})();
