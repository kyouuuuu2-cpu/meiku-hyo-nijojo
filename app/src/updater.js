// 更新と、前の版に戻すこと。どちらも GitHub の Releases からインストーラーを取って入れ直す。
// boot.js からも使う（新しい版の main.js が動かないときの助け）ので、ほかのファイルになるべく頼らない
const { app } = require("electron");
const cfg = require("./config");
const { cmpVer } = require("./core");

function make(url, allowDowngrade) {
  const { NsisUpdater } = require("electron-updater");
  const u = new NsisUpdater({ provider: "generic", url });
  u.autoDownload = false; u.autoInstallOnAppQuit = false; u.disableDifferentialDownload = true;
  u.allowDowngrade = allowDowngrade;
  u.logger = null;
  u.on("error", () => {}); // 失敗は Promise で受け取る。聞き手がないと例外になる
  return u;
}
const canUpdate = () => app.isPackaged && process.platform === "win32";

// 新しい版があればダウンロードして返す。{version, install()}／なければ null
async function fetchLatest(accept = () => true) {
  const u = make(cfg.releases + "/latest/download", false);
  const r = await u.checkForUpdates(), v = r && r.updateInfo.version;
  if (!v || cmpVer(v, app.getVersion()) <= 0 || !accept(v)) return null;
  await u.downloadUpdate();
  return { version: v, install: () => u.quitAndInstall(true, true) };
}
// 決まった版（前の版）をダウンロードして返す
async function fetchVersion(v) {
  const u = make(cfg.releases + "/download/app-v" + v, true);
  const r = await u.checkForUpdates();
  if (!r || r.updateInfo.version !== v) throw new Error("版が見つかりません: " + v);
  await u.downloadUpdate();
  return { version: v, install: () => u.quitAndInstall(true, true) };
}
module.exports = { canUpdate, fetchLatest, fetchVersion };
