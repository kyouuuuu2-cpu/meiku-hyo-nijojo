// バックアップのファイルの中身を作る（見えないページの中。拡張の裏側では Blob の住所が作れないため）
//   形はページの bkMake、急に減ったかの決まりは bkDrop と同じにする。入れる種類は FB_SECS から tms・hkx をのぞいたもの（種類が増えたら、ここにも足す）
//   写真・しまった月は番号ごとに変わらないので、1度読んだら Cache に残し、2度は読まない（無料の枠は読み出し月10GB）
{
  const SECS = /^(dr|fullc|lin|lcf|hist|mk|hk|hkn|arc|ckt|ckd|ckc|stf|dst|ws|kr)$/;
  const ARC = /\barc[rh]\d{6}[a-z0-9]{13}\b/, PH = /^[pw][a-z0-9]{8,24}$/, IMG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
  const CACHE = "bak-v1", key = (p) => "https://cache.invalid/" + p;
  const get = async (base, p, q = "") => {
    const r = await fetch(`${base}${p}.json${q}`, { cache: "no-store", signal: AbortSignal.timeout(90000) });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  };
  function flat(d) { // {種類:{…}} → 道 → 値。番号だけのところは、サーバーが配列で返すことがある
    const m = [], walk = (p, v) => {
      if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(p + "/" + k, x);
      else if (typeof v === "string" || typeof v === "number") m.push([p, v]);
    };
    for (const s in d) if (SECS.test(s)) walk(s, d[s]);
    const has = new Set(m.map((x) => x[0]));
    return m.filter(([p]) => !p.startsWith("hk/") || has.has(p.split("/", 2).join("/") + "/b")).sort((a, b) => (a[0] < b[0] ? -1 : 1)); // 本体のない件のかけらは入れない
  }
  function count(m) {
    const n = {};
    for (const u of new Set(m.map(([p]) => p.split("/", 2).join("/")))) { const s = u.split("/")[0]; n[s] = (n[s] || 0) + 1; }
    return n;
  }
  function drop(o, n) { // 前の控えより急に減ったか。しまった月（arc）が増えたときは、その分だけ減るのがふつう
    if (!o) return false;
    if (["ckt", "stf"].some((s) => (o[s] || 0) > 3 && (n[s] || 0) < o[s] / 2) || (n.arc || 0) < (o.arc || 0) - 1) return true;
    const t = (x) => Object.keys(x).reduce((a, s) => (s === "dr" || s === "arc" ? a : a + x[s]), 0);
    return (n.arc || 0) <= (o.arc || 0) && t(o) > 9 && t(n) < t(o) / 2;
  }
  const hash = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");
  ops.bak = async ({ base, ver, n: old, sum, force }) => {
    const at = Date.now(), m = flat(await get(base, "d") || {}), n = count(m);
    if (!m.length || (!force && drop(old, n))) return { st: "drop" };
    const d = JSON.stringify(Object.fromEntries(m)), s = await hash(d);
    if (sum && s === sum) return { st: "" };
    const c = await caches.open(CACHE), used = new Set();
    const load = async (p, ok) => { // 手元になければサーバーから
      used.add(key(p));
      const h = await c.match(key(p));
      if (h) return h.text();
      const v = await get(base, p);
      if (typeof v !== "string" || !ok(v)) return "";
      await c.put(key(p), new Response(v));
      return v;
    };
    const out = [`{"app":"meiku-hyo-nijojo","v":1,"ver":${JSON.stringify(ver)},"at":${at},"d":${d},"arc":{`];
    let miss = 0, k = "";
    const text = [d];
    for (const [p, v] of m) {
      const id = p.startsWith("arc/") && (ARC.exec(v) || [])[0];
      if (!id) continue;
      const f = await load(`p/${id}/f`, (x) => x[0] === "{");
      if (!f) { miss++; continue; }
      text.push(f); out.push(`${k}"${id}":${JSON.stringify(f)}`); k = ",";
    }
    out.push('},"ph":{'); k = "";
    // 写真：サーバーにあって、記録のどこかに番号が書いてあるもの
    for (const id of Object.keys(await get(base, "p", "?shallow=true") || {})) {
      if (!PH.test(id) || !text.some((x) => x.includes(id))) continue;
      const a = await load(`p/${id}/s`, (x) => IMG.test(x)), b = await load(`p/${id}/f`, (x) => IMG.test(x));
      if (!a || !b) { miss++; continue; }
      out.push(`${k}"${id}":{"s":"${a}","f":"${b}"}`); k = ",";
    }
    out.push("}}");
    for (const r of await c.keys()) if (!used.has(r.url)) await c.delete(r); // もう使っていない写真・月
    return { url: URL.createObjectURL(new Blob(out, { type: "application/json" })), n, sum: miss ? "" : s };
  };
}
