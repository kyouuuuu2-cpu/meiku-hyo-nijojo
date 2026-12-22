// にせの TMS。ログイン・店の選択・入ったばかりだとトップページに戻される・RESV と C/IN の切り替え・期限のない cookie だけをまねる
const http = require("http");
function rows(date, cin) {
  const s = [...date].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7), out = [], T = ["ダブル", "ツイン", "トリプルA", "4ベッド"];
  for (let i = 0; i < 12; i++) {
    if ((i % 2 === 0) !== cin) continue;
    const N = 1 + (s + i) % 3, n = 1 + (s >> (i % 7)) % N;
    out.push(`<tr class="search_res_list"><td>${!cin && i === 5 ? "" : 201 + i}</td><td>客の名前${i}</td><td>[${T[(s + i) % 4]}]スタンダードプラン</td><td>${n}/${N}</td><td>1/1</td></tr>`);
  }
  return out.join("");
}
function start(port = 0) {
  const o = { expired: false, broken: false, hits: 0 };
  const srv = http.createServer((q, r) => {
    const u = new URL(q.url, "http://x"), login = !o.expired && /sid=ok/.test(q.headers.cookie || "");
    const html = (b, h = {}) => { r.writeHead(200, { "content-type": "text/html; charset=utf-8", ...h }); r.end("<!DOCTYPE html><meta charset=utf-8>" + b); };
    if (u.pathname === "/lgn/do") { o.expired = false; r.writeHead(302, { location: "/", "set-cookie": "sid=ok; Path=/; HttpOnly" }); return r.end(); }
    if (u.pathname === "/shop/do") { r.writeHead(302, { location: "/", "set-cookie": "shop=1; Path=/" }); return r.end(); }
    if (u.pathname.startsWith("/lgn")) return html(`<a id="go" href="/lgn/do">login</a>`);
    if (!login) { r.writeHead(302, { location: "/lgn/" }); return r.end(); }
    if (!/shop=1/.test(q.headers.cookie || "")) return html(`<title>店の選択</title><a id="shop" href="/shop/do">店</a>`);
    if (u.pathname === "/rsv/enter") { r.writeHead(302, { location: "/rsv/sch/?type=STAY", "set-cookie": "in=1; Path=/; HttpOnly" }); return r.end(); }
    if (u.pathname.startsWith("/rsv/") && !/in=1/.test(q.headers.cookie || "")) { r.writeHead(302, { location: "/" }); return r.end(); }
    if (u.pathname === "/list") return html(`<table>${rows(u.searchParams.get("d"), u.searchParams.get("s") === "cin")}</table>`);
    if (u.pathname !== "/rsv/sch/") return html(`<title>トップページ</title><ul><li onclick="location.href='/rsv/enter'"><span> BOOKING\n SEARCH </span></li></ul>`);
    o.hits++;
    if (o.broken) return html("changed");
    const d = u.searchParams.get("date");
    html(`<input name="current_date" value="${d}"><button id="status_resv">RESV</button><button id="status_cin">C/IN</button><div id="l"></div>
<script>for(const s of ["resv","cin"])document.getElementById("status_"+s).onclick=async()=>{const t=await(await fetch("/list?d=${d}&s="+s)).text();document.getElementById("l").innerHTML=t}</script>`);
  });
  return new Promise((ok) => srv.listen(port, "127.0.0.1", () => { o.url = "http://127.0.0.1:" + srv.address().port; o.close = () => srv.close(); ok(o); }));
}
module.exports = { start, rows };
