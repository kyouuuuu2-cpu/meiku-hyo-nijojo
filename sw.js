// つながらないときも、このページを開けるようにする（v1.80）。index.html が登録する
// ・いつもネットが先。取れたものを1つだけ控え、つながらない・遅いときだけ控えを出す（古い版のまま残らないように）
// ・データ（Firebase）は別の住所なので、ここは通らない。同期はページがする
const C="makehyo-nijojo-page",PAGE=new URL("./",self.registration.scope).href,WAIT=6000;
const PARTS=["icons/icon-192.png","icons/apple-touch-icon.png","icons/favicon-32.png","lib/jsqr.js","tms-ext/qrcode.js"];
const keep=async(k,r)=>{try{await(await caches.open(C)).put(k,r);}catch(e){}}; // 控えられなくても、ページは出す

self.addEventListener("install",e=>{self.skipWaiting();
  e.waitUntil((async()=>{const c=await caches.open(C);await c.add(new Request(PAGE,{cache:"no-cache"}));await Promise.allSettled(PARTS.map(p=>c.add(new URL(p,PAGE).href)));})());});
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));

self.addEventListener("fetch",e=>{const q=e.request,u=new URL(q.url);
  if(q.method!=="GET"||!u.href.startsWith(PAGE))return;
  const rest=u.pathname.slice(new URL(PAGE).pathname.length);
  if(q.mode==="navigate"&&(rest===""||rest==="index.html"))e.respondWith(page(e));
  else if(PARTS.includes(rest))e.respondWith(fetch(q).then(r=>{if(r.ok)e.waitUntil(keep(PAGE+rest,r.clone()));return r;}).catch(async x=>{const r=await caches.match(PAGE+rest);if(r)return r;throw x;}));});

async function page(e){
  const net=fetch(PAGE,{cache:"no-cache"}).then(r=>{if(!r.ok||r.redirected)return {r};const c=r.clone();e.waitUntil(keep(PAGE,c));return {r,ok:true};});
  net.catch(()=>{});e.waitUntil(net.then(()=>{},()=>{})); // 遅くて控えを出したときも、最後まで取って次に使う
  let t;const slow=new Promise(f=>{t=setTimeout(f,WAIT);});
  let got=null,err=null;try{got=await Promise.race([net,slow]);}catch(x){err=x;}
  clearTimeout(t);if(got&&got.ok)return got.r;
  const old=await caches.match(PAGE).catch(()=>null);if(old)return old;
  if(got)return got.r; // 控えがない：返ってきたものをそのまま
  if(err)throw err;
  return (await net).r;}
