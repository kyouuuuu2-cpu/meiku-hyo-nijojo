// 最初に動くところ。新しい版が続けて起動に失敗したら、自分で直った版か前の版に入れ替える。
// 店のパソコンの前に直せる人がいないときのためのものなので、このファイルと updater.js は小さいままにする
const { app } = require("electron");
if (!app.requestSingleInstanceLock()) { app.quit(); return; } // もう動いている（そちらの画面が開く）

const { readJson, writeJson } = require("./files");
const { bootStart, bootGood, previousGood, TRIES_MAX } = require("./core");
const cfg = require("./config");
const updater = require("./updater");
require("./page"); // app:// の登録は、起動の準備ができる前にしか受け付けられない

const version = app.getVersion();
const boot = {
  st: bootStart(readJson("boot.json", {}), version),
  save(p) { boot.st = { ...boot.st, ...p }; writeJson("boot.json", boot.st); },
  previous: () => previousGood(boot.st, version)
};
boot.save();
app.setAppUserModelId("io.github.kyouuuuu2-cpu.meikuhyo");
app.userAgentFallback = app.userAgentFallback.replace(/ (?:MeikuHyo|meiku-hyo-app|Electron)\/\S+/g, ""); // TMSから見て、ふつうの Chrome と同じにする
app.commandLine.appendSwitch("lang", "ja"); // Windows の表示が何語でも、日付の欄などを日本語の形にする
app.disableHardwareAcceleration(); // 表を読むだけの常駐なので、GPU の不具合で落ちるのを避ける
app.on("window-all-closed", () => {}); // ウィンドウがなくても動き続ける
app.on("before-quit", () => boot.save({ tries: 0 })); // ふつうに終わったときは失敗に数えない

let dying = false;
function die(e) {
  if (dying) return;
  dying = true;
  const err = String(e && e.stack || e);
  console.error(err);
  try { boot.save({ crash: { t: Date.now(), version, err: err.slice(0, 2000) } }); } catch (e2) {}
  if (app.isPackaged) app.relaunch({ args: ["--hidden"] });
  app.exit(1);
}
process.on("uncaughtException", die);

// 直った新しい版があればそれを、なければ動いていた前の版を入れる
async function rescue() {
  let next = await updater.fetchLatest().catch(() => null);
  if (!next) {
    const v = boot.previous();
    if (!v) return false;
    next = await updater.fetchVersion(v);
    boot.save({ skip: version });
  }
  boot.save({ rescued: { from: version, to: next.version, t: Date.now() } });
  next.install();
  return true;
}

app.whenReady().then(async () => {
  if (boot.st.tries > TRIES_MAX && updater.canUpdate()) {
    const ok = await rescue().catch(() => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 60e3)); // 直せないとき（通信できないなど）は、少し待ってふつうに起動してみる
  }
  await require("./main").start(boot);
  setTimeout(() => { boot.st = bootGood(boot.st); boot.save(); }, cfg.healthyMs);
}).catch(die);
