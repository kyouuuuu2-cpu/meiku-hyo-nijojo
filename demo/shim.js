// お試し版の身代わり。本物のページのスクリプトより先に動く（demo/index.html が差しこむ）。
// 同じ住所（github.io）の本物のアプリと、保存場所・写真・拡張機能・データベースを分ける。
// 保存はこのページの中（メモリ）だけ。開き直すと data.json の中身にもどる。
(()=>{"use strict";
const def=(o,k,v)=>Object.defineProperty(o,k,{value:v,configurable:true,writable:true});
const data=JSON.parse(document.getElementById("demoData").textContent);

// ---- 日付を今日に合わせる：data.json を作った日（夜勤の日）から何日たったか
const H=36e5,D=864e5,p2=n=>String(n).padStart(2,"0");
const ymd=t=>{const d=new Date(t+9*H);return d.getUTCFullYear()+"-"+p2(d.getUTCMonth()+1)+"-"+p2(d.getUTCDate());}; // 日本時間
const now=Date.now(),utc=s=>Date.parse(s+"T00:00:00Z"),add=(s,n)=>new Date(utc(s)+n*D).toISOString().slice(0,10);
const n=Math.round((utc(ymd(now-6*H))-utc(data.base))/D);
const idT=t=>Math.floor(t).toString(36).padStart(9,"0");
const shift=s=>s
  .replace(/(^|\D)(20\d\d-\d\d-\d\d)(?!\d)/g,(m,a,d)=>a+add(d,n))
  .replace(/\b1[7-9]\d{11}\b/g,t=>String(Math.min(+t+n*D,now-6e4)))         // 時刻（ミリ秒）。まだ来ていない時刻にはしない
  .replace(/\b([a-z])(0[a-z0-9]{8})(?=test)/g,(m,k,t)=>k+idT(parseInt(t,36)+n*D)) // id の中の時刻
  .replace(/\b(\d\d)(\d\d)-([1-3]\d\d)\b/g,(m,a,b,r)=>{const d=add(data.base.slice(0,4)+"-"+a+"-"+b,n);return d.slice(5,7)+d.slice(8)+"-"+r;}); // 忘れ物の番号
const x=JSON.parse(shift(JSON.stringify(data.x)));
if(x.tms){x.tms.at=x.tms.a60=now;for(const d in x.tms.days)x.tms.days[d].at=now;} // TMSは、いま読んだばかり
for(const h of Object.values(x.hk||{}))if(h.b.wk)h.b.wk=h.b.wk.map(w=>(w+n%7+7)%7).sort(); // 毎週の曜日も同じだけずらす
const ph=new Map(Object.entries(JSON.parse(shift(JSON.stringify(Object.keys(data.ph))))).map(([i,k])=>[k,Object.values(data.ph)[i]]));

// ---- 保存場所。本物の localStorage・sessionStorage・写真・バックアップには触らない
class Mem{getItem(k){return Object.hasOwn(this,k)?this[k]:null;}setItem(k,v){this[k]=String(v);}removeItem(k){delete this[k];}
  clear(){for(const k of Object.keys(this))delete this[k];}key(i){return Object.keys(this)[i]??null;}get length(){return Object.keys(this).length;}}
const ls=new Mem(),ss=new Mem();
ls.setItem("makehyo-nijojo-ext-v1",JSON.stringify(x));ls.setItem("makehyo-nijojo-device","お試し");
def(window,"localStorage",ls);def(window,"sessionStorage",ss);
const boxes=new Map(),url=q=>new URL(typeof q==="string"?q:q.url,location.href).href;
class Box{constructor(){this.m=new Map();}
  async put(q,r){this.m.set(url(q),await r.blob());}
  async match(q){const b=this.m.get(url(q));return b&&new Response(b);}
  async delete(q){return this.m.delete(url(q));}
  async keys(){return [...this.m.keys()].map(u=>new Request(u));}}
const box=k=>boxes.get(k)||(boxes.set(k,new Box()),boxes.get(k));
def(window,"caches",{open:async k=>box(k),delete:async k=>boxes.delete(k),has:async k=>boxes.has(k),keys:async()=>[...boxes.keys()],
  match:async q=>{for(const b of boxes.values()){const r=await b.match(q);if(r)return r;}}});
for(const [k,v] of ph)box("makehyo-nijojo-ph").m.set(url("/__ph/"+k),new Blob([v]));
def(window,"indexedDB",undefined);
if(navigator.serviceWorker)def(navigator.serviceWorker,"register",()=>new Promise(()=>{}));

// ---- 通信しない（CSP でも止めている）。つなぐリンクで開いても、つながない
const fetch0=window.fetch.bind(window);
def(window,"fetch",(q,o)=>/^(data|blob):/.test(typeof q==="string"?q:q.url||String(q))?fetch0(q,o):Promise.reject(new TypeError("demo")));
def(window,"EventSource",class extends EventTarget{close(){}});
def(navigator,"sendBeacon",()=>false);
if(location.hash)history.replaceState(null,"",location.pathname+location.search);
const stop=e=>e.stopImmediatePropagation();
addEventListener("hashchange",stop,true);
addEventListener("storage",stop,true); // 本物のアプリを並べて開いていても、読み直さない

// ---- 拡張機能とやりとりしない（本物の連携コードとTMSのデータが来る・設定を変えてしまうため）
const mk=d=>d&&/^MAKEHYO_/.test(d.type||"");
addEventListener("message",e=>{if(mk(e.data))stop(e);},true);
const pm=window.postMessage.bind(window);
def(window,"postMessage",(d,...a)=>{if(!mk(d))pm(d,...a);});
for(const k of ["tmsExt","tmsExtVer"])delete document.documentElement.dataset[k];
new MutationObserver(()=>{const s=document.documentElement.dataset;if("tmsExt" in s)delete s.tmsExt;if("tmsExtVer" in s)delete s.tmsExtVer;}).observe(document.documentElement,{attributes:true});

// ---- 隠している画面（同期・改修など）は出さない：左上のアイコンを押しても何も起きない
for(const t of ["touchstart","pointerdown","keydown"])addEventListener(t,e=>{if(e.target.closest&&e.target.closest("#logo")){stop(e);if(t==="touchstart")e.preventDefault();}},{capture:true,passive:false});
document.addEventListener("DOMContentLoaded",()=>{const l=document.getElementById("logo");if(!l)return;
  const b=document.createElement("span");b.textContent="お試し";b.className="demoB";l.after(b);l.tabIndex=-1;
  const s=document.createElement("style");s.textContent=".demoB{flex:none;align-self:center;font-size:var(--fs-s);font-weight:700;line-height:1;white-space:nowrap;color:#fff;background:var(--accent);border-radius:999px;padding:5px 8px}";document.head.append(s);});

// ---- 開いたまま30分はなれて戻ったら、はじめの中身にもどす（スマホは、閉じても裏に残っていることがある）
let away=0;
document.addEventListener("visibilitychange",()=>{if(document.hidden)away=Date.now();else if(away&&Date.now()-away>30*6e4)location.reload();});
addEventListener("pageshow",e=>{if(e.persisted)location.reload();});

// ---- ここまで全部できたときだけ、本物のページのスクリプトを動かす（分けられていないまま動くと、本物のデータを触ってしまうため）
window.DEMO_RUN=()=>{if(window.localStorage!==ls||window.sessionStorage!==ss||window.indexedDB)throw new Error("demo: not isolated");
  const a=document.getElementById("demoApp"),s=document.createElement("script");s.textContent=a.textContent;a.replaceWith(s);};
})();
