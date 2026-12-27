// 自動バックアップ（v4.2、陳さんの希望）。メイク表のページを閉じていても、30分ごとに記録を「ダウンロード/SPIバックアップ」へ保存する。
//   ファイルの形はページの bkMake と同じ（戻すのはページの「バックアップから戻す」）。中身を作るのは見えないページ（hidden-bak.js）
//   chrome.storage.local の "bak" = {on, at:最後に保存した時刻, n:種類ごとの件数, sum:中身の印, st:""|"drop"|"err"|"net"|"ask", busy:始めた時刻}
// ・残す数はどの端末も同じ（陳さんの決定）：24時間は30分ごとの全部、その前は1日1つ（その日の最後）で30日
//   いちばん新しいもの＋「24時間/時刻」48個＋「30日/日にち」31個。名前を使い回して上書きするので、古いものを消す手間がいらない（消すには履歴を残す必要がある）
//   変わっていなければ書かないので、前の日の同じ時刻のものが残っていることがある。いつのものかは、更新日時と中の at でわかる
// ・急に減ったとき（drop）・空のときは書かない：消えたあとの中身で控えをつぶさないため
// ・ダウンロードの吹き出しを出さない（downloads.ui）。履歴からも消す
// ・Chrome の設定「ダウンロード前に各ファイルの保存場所を確認する」がオンだと、拡張からは止められず、毎回聞く窓が出る。1回で取り消して "ask" にし、人が押すまでもう試さない（30分ごとに窓が出ないように）
// ・入り切りと様子を出すのはページの「バックアップ」の小窓（content.js の MAKEHYO_BAK）
const bakFiles = (d = new Date()) => {
  const z = (n) => String(n).padStart(2, "0"), f = (p) => `SPIバックアップ/${p}.json`;
  return [f(`24時間/${z(d.getHours())}時${d.getMinutes() < 30 ? "00" : "30"}分`), f(`30日/${z(d.getDate())}日`), f("SPI二条城前_バックアップ")];
};
const BAK_MS = 5 * 60e3, BAK_DAY = 24 * 3600e3;
const bakGet = async () => (await chrome.storage.local.get("bak")).bak || {};
let bakQ = Promise.resolve();
const bakSet = (o) => (bakQ = bakQ.catch(() => {}).then(async () => chrome.storage.local.set({ bak: { ...await bakGet(), ...o } }))); // 同時に書いて、片方が消えないように
async function ensureBak() {
  const { on } = await bakGet();
  if (!on) await chrome.alarms.clear("bak");
  else if (!await chrome.alarms.get("bak")) await chrome.alarms.create("bak", { delayInMinutes: 1, periodInMinutes: 30 });
}
async function saveFile(url, filename) {
  await chrome.downloads.setUiOptions({ enabled: false }).catch(() => {});
  let id;
  try {
    id = await chrome.downloads.download({ url, filename, conflictAction: "overwrite", saveAs: false });
    for (const t = Date.now(); ;) {
      const [x] = await chrome.downloads.search({ id });
      if (!x || x.state === "interrupted") throw new Error(x && x.error || "gone");
      if (x.state === "complete") return;
      if (!x.filename && Date.now() - t > 5000) throw new Error("ask"); // 保存先が決まらない＝聞く窓が出ている
      if (Date.now() - t > 60000) throw new Error("timeout");
      await new Promise((r) => setTimeout(r, 200));
    }
  } finally {
    if (id !== undefined) { await chrome.downloads.cancel(id).catch(() => {}); await chrome.downloads.erase({ id }).catch(() => {}); } // 終わったものの cancel は何もしない
    await chrome.downloads.setUiOptions({ enabled: true }).catch(() => {});
  }
}
// now＝人が押した（変わっていなくても書く）。force＝急に減っていても書く
async function backup({ now = false, force = false } = {}) {
  if (backup.on) return;
  backup.on = true;
  try {
    await oneAtATime(async () => { // TMS の読み取りと同じ見えないページを使うので、順番に
      const b = await bakGet(), { fb } = await chrome.storage.local.get("fb");
      if (!b.on || (b.st === "ask" && !now)) return;
      if (!fb) return bakSet({ st: "net" });
      await bakSet({ busy: Date.now() });
      let r;
      try {
        r = await limit((async () => {
          await Hidden.openBak();
          const x = await Hidden.bak({ base: `https://${fb.db}/s/${fb.code}/`, ver: "ext-" + chrome.runtime.getManifest().version, n: b.n || null, sum: now || force || Date.now() - (b.at || 0) > BAK_DAY ? "" : b.sum || "", force }); // 1日に1回は、同じ中身でも書く（ファイルを消されたときのため）
          if (!x.url || !(await bakGet()).on) return x;
          try { for (const f of bakFiles()) await saveFile(x.url, f); } catch (e) { return { st: e.message === "ask" ? "ask" : "err" }; }
          return x;
        })(), BAK_MS);
      } catch (e) { r = { st: "net" }; }
      await Hidden.close();
      await bakSet(r.url ? { at: Date.now(), n: r.n, sum: r.sum, st: "", busy: 0 } : { st: r.st || "", busy: 0 });
    });
  } catch (e) { await bakSet({ busy: 0 }).catch(() => {}); } finally { backup.on = false; }
}
chrome.alarms.onAlarm.addListener((a) => { if (a.name === "bak") backup(); });
chrome.runtime.onInstalled.addListener(ensureBak);
chrome.runtime.onStartup.addListener(ensureBak);
ensureBak();
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !(sender.url || "").startsWith(PAGE)) return;
  if (m.type === "BAK_SET") { // 先に返事をしてから保存する
    bakSet({ on: !!m.on, ...(m.on ? {} : { st: "", busy: 0 }) }).then(ensureBak).then(() => { reply(true); if (m.on) backup({ now: true }); }, () => reply(false));
    return true;
  }
  if (m.type === "BAK_NOW") backup({ now: true, force: !!m.force });
});
