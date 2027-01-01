// お試し版の中身（demo/data.json）を作る。お客様・スタッフの名前は全部つくりもの。日付は shim.js が今日に合わせるので、作り直すのは中身を変えたいときだけ
// 使い方：このフォルダの1つ上で python3 -m http.server 8765 → node demo/make.js（playwright が要る。日本時間の6時〜15時半に。ほかの時刻は OFFH=時間 でずらす）
const {chromium}=require('playwright'),fs=require('fs'),OFF=(+process.env.OFFH||0)*36e5;
(async()=>{const br=await chromium.launch(),c=await br.newContext({locale:'ja-JP',timezoneId:'Asia/Tokyo'}),p=await c.newPage();
 if(OFF)await c.addInitScript(o=>{const R=Date;window.Date=class extends R{constructor(...a){if(a.length)super(...a);else super(R.now()+o);}static now(){return R.now()+o;}};},OFF);
 await c.addInitScript(()=>{localStorage.setItem('makehyo-nijojo-device','お試し');});
 const U=process.env.PAGE||'http://127.0.0.1:8765/index.html';
 await p.goto(U);await p.evaluate(()=>sessionStorage.setItem('makehyo-nijojo-full','2'));await p.reload();await p.waitForTimeout(1500);
 const r=await p.evaluate(async()=>{
  const H=36e5,D=864e5,now=Date.now(),td=today(),bt=bizToday();let q=0;
  const tid=(k,t)=>k+Math.floor(t).toString(36).padStart(9,"0")+"test"+(q++).toString(36).padStart(2,"0");
  const at=(d,h,m=0)=>Math.min(now-6e4*3,new Date(d+"T00:00:00").getTime()+h*H+m*6e4);
  // スタッフ
  const F=["田中","佐藤","林","鈴木","木村"],M=["山本","グエン","高橋","リン","中村","小林"];
  F.forEach((n,i)=>X2.stf[tid("s",now-60*D+i)]={n,r:"f",t:now-60*D+i});const mid=[];M.forEach((n,i)=>{const id=tid("s",now-60*D+9+i);mid.push(id);X2.stf[id]={n,r:"m",t:now-60*D+9+i};});
  // TMS（材料だけ。ファイルには入らない）
  const day=i=>ROOMS.map(([no,t],k)=>({q:(Math.imul(k*61+(i+80)*137+7,2654435761)>>>0)%20,no,t})).filter(x=>x.q<15).map(x=>({r:x.no,n:["1/1","1/2","2/2","1/3","2/3","3/3","1/1","2/4"][x.q%8],t:TNAME[x.t]}));
  const days={};for(let i=-45;i<40;i++)days[addD(bt,i)]={ok:true,at:now,rows:day(i)};
  X2.tms={at:now,base:bt,days,map:{},a60:0};
  // リネン発注
  const X0=lnDefaultDate();for(let i=12;i>0;i--){const X=addD(X0,-i),L=linRec(X);lnCfg(addD(X,2)).it.forEach((it,k)=>{if(it.f===null)L.cnt[it.k]=it.u*((k*5+i*3)%4);});
   lnPersist(X,true);L.printed=L.snap.at=at(addD(X,1),2,10+i);}
  saveTmsDays({days:[],mode:"out",a60:now});
  // 出勤
  for(let d=-31;d<15;d++)for(let i=0;i<6;i++)if((i*2+d+60)%6<3+(d+60)%2)sfPut(addD(bt,d),mid[i],"〇",M[i]);
  {const fid=Object.keys(X2.stf).filter(id=>X2.stf[id].r==="f"),W=["早","早18","中","","夜","20夜","","早","中","夜","","有"];
   for(let d=-31;d<32;d++)fid.forEach((id,i)=>{const v=W[(d+60+i*5)%12];if(v)sfPut(addD(bt,d),"f-"+id,v,F[i]);});
   const sl=(ago,d,i,o,v)=>{const a=now-ago*H;X2.sfl[tid("s",a)]={a,w:"お試し",d:addD(bt,d),k:"f-"+fid[i],n:F[i],o,v};};sl(30,12,0,"夜","早");sl(7,5,1,"中","");}
  const OS=d=>new Set(X2.hist[d]?X2.hist[d].o:(outsOn(d)||{rooms:[]}).rooms),SS=d=>Object.keys((X2.hist[d]?X2.hist[d].st:staysOn(d))||{});
  // 連泊清掃（連泊の部屋から）
  for(let d=-30;d<10;d++){const dd=addD(bt,d),st=SS(dd),o=OS(dd),l=st.filter(no=>!o.has(no)).slice(0,(d+60)%3);if(l.length)X2.fullc[dd]=l.sort();}
  // メイク表
  const plan=(d)=>{const O=OS(d),Y=new Set(SS(d)),s={};if(!O.size)return null;for(const [no] of ROOMS)s[no]=O.has(no)?'out':Y.has(no)?'':'vac';const cl=ROOMS.map(r=>r[0]).filter(no=>s[no]==="out"||(X2.fullc[d]||[]).includes(no)),nm=dsOf(d).map(x=>x[1]).slice(0,5),as={},per=Math.ceil(cl.length/nm.length);cl.forEach((no,i)=>as[no]=Math.floor(i/per)+1);return {s,as,nm};};
  for(let i=-30;i<0;i++){const d=addD(td,i),x=plan(d);if(!x)continue;const fs=new Set(X2.fullc[d]||[]);
   X2.mk[d]={f:1,r:ROOMS.map(([no])=>({out:"o",sc:"s",vac:"v"})[x.s[no]||(fs.has(no)?"sc":"")]||"-").join(""),a:ROOMS.map(([no])=>x.as[no]||0).join(""),s:x.nm.map(name=>({name})),p:at(addD(d,-1),23,20)};}
  for(let i=0;i<5;i++){const d=addD(td,i),x=plan(d);if(!x)continue;const auto={};if(i<3)for(const k in x.as)auto[k]=true;
   X2.dr[d]={state:Object.fromEntries(Object.entries(x.s).filter(e=>e[1])),assign:i<3?x.as:{},auto,sheets:x.nm.map(name=>({name})),c:{}};}
  // 写真
  const put=async(t,f)=>{const id=tid("p",t);return pic(id,f);};
  async function pic(id,f){for(const [z,L] of [["s",PH_S],["f",1200]]){const c=document.createElement("canvas");c.width=L;c.height=L*.75;const g=c.getContext("2d");g.scale(L/400,L/400);
    const B=(c,...a)=>{g.fillStyle=c;g.fillRect(...a);},R=(c,x,y,w,h,r)=>{g.fillStyle=c;g.beginPath();g.roundRect(x,y,w,h,r);g.fill();},C=(c,x,y,r)=>{g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,7);g.fill();},S=(c,w,...pt)=>{g.strokeStyle=c;g.lineWidth=w;g.lineCap=g.lineJoin="round";g.beginPath();pt.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.stroke();},T=(t,x,y,s,c="#262626")=>{g.fillStyle=c;g.font=`700 ${s}px sans-serif`;g.fillText(t,x,y);};
    f({g,B,R,C,S,T});R("rgba(0,0,0,.45)",300,268,92,24,6);T("見本の写真",308,285,15,"#fff");
    await phPut(id+"/"+z,c.toDataURL("image/jpeg",.82));}return id;}
  const desk=o=>o.B("#b99a74",0,0,400,300),sheet=o=>{o.B("#e9e6df",0,0,400,300);o.S("#d8d4ca",3,[0,90],[400,70]);};
  const P={
   ac:o=>{o.B("#d9d4c8",0,0,400,300);o.R("#f7f7f4",50,60,300,110,10);o.B("#c9cac6",50,140,300,5);for(let i=0;i<4;i++)o.B("#9da09b",70,150+i*4,260,2);o.C("#4f7560",325,82,5);for(let i=0;i<5;i++)o.C("#7fa6bd",130+i*32,195+(i*37)%50,5);},
   label:o=>{o.B("#8d8375",0,0,400,300);o.B("#fdfdfb",70,40,260,210);o.T("AC-302",100,100,34);o.T("FILTER X-15",100,140,22);for(let i=0;i<34;i++)o.B("#262626",100+i*6,165,i%3?2:4,55);},
   ceil:o=>{o.B("#efece4",0,0,400,300);o.g.globalAlpha=.5;o.C("#c9a86a",190,130,75);o.C("#b8924f",215,145,45);o.g.globalAlpha=1;o.S("#d5d0c4",3,[0,230],[400,230]);},
   box:o=>{o.B("#cfcac0",0,0,400,300);o.R("#c79a63",80,80,240,160,4);o.B("#e3c48f",185,80,30,160);o.R("#fff",230,150,75,55,2);o.T("フロント",236,182,15);},
   lamp:o=>{o.B("#3d3a37",0,0,400,300);o.R("#6d6761",150,60,100,90,12);o.C("#8f8982",200,165,32);o.S("#c0392b",5,[165,130],[235,200]);o.S("#c0392b",5,[235,130],[165,200]);},
   umb:o=>{sheet(o);o.g.save();o.g.translate(200,150);o.g.rotate(-.5);o.R("#25365a",-130,-14,210,28,14);o.S("#8a5a34",9,[80,0],[125,0],[135,14],[122,24]);o.B("#dfe4ee",20,-14,8,28);o.g.restore();},
   chg:o=>{desk(o);o.R("#fafafa",70,100,75,75,14);o.S("#fafafa",7,[145,138],[200,180],[250,110],[310,160],[330,120]);o.R("#ddd",318,95,24,28,4);},
   glass:o=>{sheet(o);o.g.lineWidth=8;o.g.strokeStyle="#2b2b2b";for(const x of [135,255]){o.g.beginPath();o.g.ellipse(x,155,45,34,0,0,7);o.g.stroke();}o.S("#2b2b2b",7,[180,150],[210,150]);o.S("#2b2b2b",7,[90,150],[70,110]);o.S("#2b2b2b",7,[300,150],[325,110]);},
   ear:o=>{desk(o);o.R("#fdfdfd",130,90,140,115,34);o.S("#d5d5d5",3,[132,130],[268,130]);o.C("#5fae7a",200,150,4);},
   wal:o=>{sheet(o);o.R("#6b4226",100,85,200,135,10);o.S("#4b2c17",3,[100,150],[300,150]);o.C("#caa24d",285,150,9);},
   scarf:o=>{sheet(o);for(let i=0;i<7;i++)o.R(i%2?"#a33d3d":"#e6d8c3",80+i*35,70,35,140,0);for(let i=0;i<14;i++)o.S("#a33d3d",3,[88+i*17,210],[86+i*17,232]);},
   cap:o=>{sheet(o);o.g.fillStyle="#3f6b52";o.g.beginPath();o.g.arc(190,170,75,Math.PI,0);o.g.fill();o.R("#2f5340",180,165,150,18,9);},
   book:o=>{desk(o);o.R("#3b5f8a",120,50,160,210,4);o.R("#f4efe2",140,80,120,50,2);o.T("KYOTO",155,113,24);},
   toy:o=>{sheet(o);o.C("#b98a5a",200,165,60);o.C("#b98a5a",200,95,42);o.C("#b98a5a",168,62,15);o.C("#b98a5a",232,62,15);o.C("#262626",186,90,5);o.C("#262626",214,90,5);o.C("#6b4226",200,106,7);}};
  // 忘れ物
  const rooms=ROOMS.map(r=>r[0]),wsNoOf={};
  const W=async(ago,ri,m,w,ph,e)=>{const d=addD(td,-ago),r=rooms[ri%rooms.length],t=at(d,11,20+ri),l=[];for(const k of ph)l.push(await put(t+l.length,P[k]));
   const base=d.slice(5).replace("-","")+"-"+r;let no=base,n=1;while(Object.values(X2.ws).some(x=>x.b.no===no))no=base+"-"+(++n);
   X2.ws[tid("w",t)]={b:{no,r,d,m,w,t,ph:l},...(e?{e:{t:Math.min(now-6e4,t+e[1]*D),k:e[0]}}:{})};return no;};
  await W(0,4,"白い充電器とケーブル","田中",["chg"]);const nU=await W(1,12,"紺色の傘。窓の横","佐藤",["umb"]);await W(1,12,"京都のガイドブック","佐藤",["book"]);
  const nE=await W(2,20,"ワイヤレスイヤホン。ベッドの下","林",["ear"]);await W(4,7,"黒い眼鏡。洗面台","鈴木",["glass"]);await W(6,25,"緑の帽子","木村",["cap"]);
  await W(9,15,"赤いしまのマフラー。クローゼット","田中",["scarf"]);await W(12,2,"くまのぬいぐるみ","林",["toy"]);
  await W(5,18,"茶色の財布。お客様が取りに来た","佐藤",["wal"],["r",1]);await W(16,9,"ビニール傘","鈴木",["umb"],["d",9]);await W(22,28,"眼鏡。着払いで発送","木村",["glass"],["r",3]);
  // 引継
  const K=async(x,o)=>{const t=now-o.ago*H,ph=[];for(const k of o.ph||[])ph.push(await put(t+ph.length,P[k]));
   const h={b:{x,d:o.d||"",...(o.h?{h:o.h}:{}),...(o.wk?{wk:o.wk,ws:t,...(o.wt!=null?{wt:now-o.wt*H}:{})}:{}),w:"="+o.w,t,...(ph.length?{ph}:{})},s:{},c:{}};
   for(const [w,ago,y,pp] of o.c||[]){const ct=now-ago*H,l=[];for(const k of pp||[])l.push(await put(ct+l.length,P[k]));h.c[tid("h",ct)]={w:"="+w,t:ct,x:y,...(l.length?{ph:l}:{})};}
   if(o.e!=null){const et=now-o.e*H;h.e={t:et};h.c[tid("h",et)]={k:"e",t:et};}X2.hk[tid("h",t)]=h;};
  await K("302 エアコンから水が落ちる。部品が届いたら業者に電話",{ago:9*24,w:"田中",d:addD(td,-1),ph:["ac","label"],c:[["田中",8*24,"部品の取り寄せに1週間"],["佐藤",30,"まだ届いていない。明日もう一度確認お願いします"],["鈴木",3,"業者に電話した。明日の午後に来る",["box"]]]});
  await K("合鍵をメーカーに返送する",{ago:6*24,w:"鈴木",d:td});
  await K(`#${nU} 傘のお客様から電話。明日の夕方に取りに来る`,{ago:5,w:"林",c:[["佐藤",2,"フロントの棚に出しておきました"]]});
  await K(`#${nE} イヤホンは着払いで発送の希望。住所の連絡待ち`,{ago:28,w:"田中"});
  await K("205 天井にしみ。水漏れかもしれないので、しばらく売り止め",{ago:2*24+3,w:"木村",ph:["ceil"],c:[["田中",40,"設備の人に写真を送った"],["林",20,"金曜の午前に見に来る"]]});
  await K("夜の配達は裏口で受け取る（正面の工事が終わるまで）",{ago:19*24,w:"佐藤"});
  await K("1階の廊下の電球が1つ切れている",{ago:11,w:"林",ph:["lamp"]});
  await K("エレベーターの点検で10時から12時まで止まります。エントランスに案内を出す",{ago:26,w:"田中",d:addD(td,2),h:"09:00"});
  await K("108 ベッドの脚の交換部品が届く",{ago:3*24,w:"佐藤",d:addD(td,6)});
  await K("消防点検の立ち会い",{ago:8*24,w:"鈴木",d:addD(td,18),h:"14:00"});
  await K("団体のお客様 朝食の数を最終確認",{ago:7,w:"木村",d:addD(td,3),h:"18:00"});
  const wd=n=>(new Date(td+"T00:00:00").getDay()+n)%7;
  await K("リネンの空き袋をまとめて裏に出す",{ago:15*24,w:"佐藤",wk:[wd(0)],h:"08:00"});
  await K("自動販売機の補充と売上の確認",{ago:15*24,w:"田中",wk:[wd(3)],wt:60});
  await K("植木の水やり",{ago:15*24,w:"林",wk:[wd(2),wd(5)],h:"10:00",wt:20});
  const E=["製氷機のフィルターを交換","カードキーの在庫を数える","301 テレビのリモコンの電池を交換","ロビーの加湿器を掃除","210 ドアの音。油をさした","領収書の用紙を注文","駐輪場の看板を直す","107 シャワーの出が弱い。ヘッドを交換","新聞の部数を1つ減らす","コーヒーマシンの掃除","303 カーテンのフックが外れた","タクシー会社の電話番号が変わった","非常灯の電池を交換","211 冷蔵庫の音。交換した","傘立てを出す","電話機3番の調子が悪い","消毒液の補充を注文","自転車の鍵を1本なくした。合鍵を作成","両替の金種を変更","104 換気扇の掃除","防犯カメラの時計を合わせる","レジのロール紙を補充"];
  for(let i=0;i<E.length;i++){const a=(1.4*i+1.5)*24+i%5;await K(E[i],{ago:a+30,w:F[i%5],e:a,c:i%3?[]:[[F[(i+2)%5],a+4,"終わりました。記録もつけました"]]});}
  // Check List
  const L=[["鍵とカードの数を確認","レジの金額を確認","ロビーの掃除","朝食の電話を業者に入れる","新聞を並べる"],["チェックインの部屋を確認","両替の準備","アメニティの補充","ゴミを裏に出す"],["売上の締め","正面の入口を閉める","館内の見回り","明日の到着リストを印刷"]];
  const LU={"ゴミを裏に出す":["トイレ","喫煙所","ランドリー","フロント"],"アメニティの補充":["1F倉庫","各階"]}; // 子項目
  const LS={"鍵とカードの数を確認":"キーボックスを開けて、鍵とカードを数える\nノートの数と合っているか見る\n合わないときは、夜の担当に聞く","レジの金額を確認":"お札と小銭を分けて数える\n前の日の締めの金額とくらべる\n差があったら、引継に書く","ロビーの掃除":"床を掃いて、モップをかける\nテーブルとソファをふく\nごみ箱の袋を替える","朝食の電話を業者に入れる":"明日の朝食の数を予約表で数える\n業者に電話して、数と届ける時間を伝える","両替の準備":"千円札と小銭の残りを数える\n足りない分を金庫から出す","売上の締め":"売上の紙を印刷する\n現金を数えて、紙と合わせる\n封筒に入れて金庫にしまう","館内の見回り":"上の階から順に廊下を歩く\n非常口の前に物がないか見る\n窓と裏口の鍵を見る"}; // 手順
  L.forEach((l,s)=>l.forEach((x,k)=>{const id=tid("c",now-20*D+s*9+k);X2.ckt[id]={x,s,o:k+1,c:now-20*D,...(LS[x]?{m:LS[x]}:{}),...(LU[x]?{u:LU[x].map((y,n)=>["u"+(n+1),y])}:{})};
   for(let b=0;b<2;b++){if(b?(s*7+k*3)%11===5:s>0||k>2)continue;const d=addD(ckDay(),-b);for(const y of LU[x]?LU[x].map((_,n)=>id+"~u"+(n+1)):[id])(X2.ckd[d]=X2.ckd[d]||{})[y]={t:at(d,8+s*7,k*13)};}}));
  // 特別清掃（毎日少しずつ。1つは全部終わり）
  const sp=async(x,ago,k,fr,ph)=>{const t=now-ago*D,l=[];for(const q of ph||[])l.push(await put(t+l.length,P[q]));const r={};
   ROOMS.slice(0,k).forEach(([no],i)=>r[no]=at(addD(td,-Math.max(fr,Math.round((k-1-i)/6)+fr)),10,i));
   X2.sp["s"+tid("",t)]={b:{x,t,ph:l.map(i=>{const j="s"+i.slice(1);return j;})},r};for(const i of l)for(const z of ["s","f"]){await phPut("s"+i.slice(1)+"/"+z,await phHave(i+"/"+z));}};
  await sp("エアコンのフィルター清掃\n外して水洗い。乾いてから戻す",4,15,0,["ac"]);await sp("カーテンの洗濯",16,33,8);
  // 周知事項（[内容, 何日前に出したか, いつまで＝今日から何日後]）
  for(const [x,ago,d] of [["朝食について\nお客様から何か声があったら、引継に書いてください（意見を集計しています）", 40, null], ["両替はコインランドリー用だけ\nそれ以外はお断りしてください。\n例：1万円を千円札に → できません", 30, null], ["駐車場はありません\nとなりの契約駐車場に停めるお客様がいます。近くのコインパーキングを案内してください", 18, null], ["パン屋さん お休み", 3, 4], ["「まだチェックアウトしていない予約があります」と出たら\n① 昨日のチェックインの画面を開く\n② 残っている予約を1つずつ開いて、チェックアウトにする\n③ もう一度、日締めをする", 11, null]])X2.sj[tid("j",now-ago*D)]={b:{x,t:now-ago*D,...(d?{d:addD(td,d)}:{})}};
  // 退室チェック（今日の表の、はじめの4室）
  const co=ROOMS.map(r=>r[0]).filter(no=>X2.dr[td]&&X2.dr[td].state[no]==="out").slice(0,4);X2.co[td]={};co.forEach((no,i)=>X2.co[td][no]=at(td,8,30+i*7));
  saveX();const ids=phUsed(),ph={};for(const i of ids)for(const z of ["s","f"])ph[i+"/"+z]=await phHave(i+"/"+z);
  const x=JSON.parse(localStorage.getItem(KEY2));delete x.arc;delete x.hkx;
  return {base:bt,x,ph};});
 fs.writeFileSync(__dirname+'/data.json',JSON.stringify(r));
 console.log(r.base,JSON.stringify(r).length,Object.keys(r.ph).length,Object.values(r.ph).every(Boolean));
 await br.close();})().catch(e=>{console.error(e);process.exit(1);});
