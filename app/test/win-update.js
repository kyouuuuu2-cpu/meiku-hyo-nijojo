// Windows だけ：本物のインストーラーで、入れる → 自動更新 → 前の版に戻す → 起動できない版から自動で戻る、と本物の印刷を通す。
// 今入っている MeikuHyo とその設定を上書きするので、GitHub Actions など使い捨てのパソコンで動かす
const { execFileSync, spawn } = require("child_process");
const { _electron } = require("playwright-core");
const fs = require("fs"), path = require("path"), http = require("http"), assert = require("assert");
const fake = require("./fake-tms");
if (process.platform !== "win32" || !process.env.CI) { console.error("CI の Windows でだけ動かしてください"); process.exit(1); }

const root = path.join(__dirname, ".."), out = path.join(root, "dist", "update-test");
const data = path.join(process.env.APPDATA, "MeikuHyo"), exe = path.join(process.env.LOCALAPPDATA, "Programs", "meiku-hyo-app", "MeikuHyo.exe");
const boot = () => { try { return JSON.parse(fs.readFileSync(path.join(data, "boot.json"), "utf8")); } catch (e) { return {}; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, what, ms = 120000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error("待っても起きない: " + what + " " + JSON.stringify(boot())); await sleep(300); } };
const running = (v) => () => { const b = boot(); return b.version === v && b.tries === 0 && b.good && b.good[0] === v; };
const kill = () => { try { execFileSync("taskkill", ["/F", "/IM", "MeikuHyo.exe"], { stdio: "ignore" }); } catch (e) {} };
const start = () => spawn(exe, ["--hidden"], { detached: true, stdio: "ignore" }).unref();

function build(v) {
  execFileSync(process.execPath, [path.join(root, "node_modules", "electron-builder", "cli.js"), "--win", "nsis", "--publish", "never",
    "--config.extraMetadata.version=" + v, "--config.compression=store", "--config.directories.output=" + path.join(out, v)], { cwd: root, stdio: "inherit" });
}

(async () => {
  build("0.0.1"); build("0.0.2");
  const main = path.join(root, "src", "main.js"), src = fs.readFileSync(main);
  try { fs.writeFileSync(main, 'throw new Error("起動できない版（テスト）");\n'); build("0.0.3"); } finally { fs.writeFileSync(main, src); }

  let latest = "0.0.1";
  const rel = http.createServer((q, r) => {
    const p = new URL(q.url, "http://x").pathname, m = p.match(/^\/(?:latest\/download|download\/app-v([\d.]+))\/([^/]+)$/);
    const f = m && path.join(out, m[1] || latest, decodeURIComponent(m[2]));
    if (!f || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-length": fs.statSync(f).size }); fs.createReadStream(f).pipe(r);
  });
  await new Promise((r) => rel.listen(0, "127.0.0.1", r));
  const tms = await fake.start();
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, "override.json"), JSON.stringify({ tms: tms.url, releases: "http://127.0.0.1:" + rel.address().port, healthyMs: 3000, updateFirstMs: 2000, updateEveryMs: 4000, idleSec: 0 }));

  execFileSync(path.join(out, "0.0.1", "meiku-hyo-setup-0.0.1.exe"), ["/S"]);
  start(); await until(running("0.0.1"), "0.0.1 が動く"); console.log("ok 入れて動く");
  const login = execFileSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"]).toString();
  assert.match(login, /MeikuHyo\.exe.*--hidden/, "自動起動に入っている"); console.log("ok 自動起動");

  latest = "0.0.2"; await until(running("0.0.2"), "0.0.2 に自動更新"); console.log("ok 自動更新");

  kill(); await sleep(2000);
  const app = await _electron.launch({ executablePath: exe, args: [] });
  const w0 = async (app, p) => { for (let i = 0; i < 100; i++) { const x = app.windows().find((y) => y.url().startsWith("app://meiku/" + p) && (p || y.url() === "app://meiku/")); if (x) return x; await sleep(200); } throw new Error("窓がない " + p); };
  const m = await w0(app, "");
  await m.locator(".room", { hasText: "301" }).first().click();
  const paper = path.join(root, "dist", "print-test.pdf"), printed = "C:\\meiku-print.pdf"; // app.yml がこのファイルに出すプリンター MeikuTest を作っている
  await m.click("#btnPrint"); const pw = await w0(app, "ui/print.html");
  await pw.waitForSelector("#go:enabled"); await pw.selectOption("#p", "MeikuTest"); await pw.click("#go");
  let size = -1; await until(() => { const n = fs.existsSync(printed) ? fs.statSync(printed).size : 0, same = n > 1000 && n === size; size = n; return same; }, "印刷", 60000);
  fs.copyFileSync(printed, paper); console.log("ok 印刷 " + size);
  await m.evaluate(() => localStorage.setItem("makehyo-nijojo-test", "keep"));
  await Promise.all([m.waitForNavigation(), (async () => { for (let i = 0; i < 5; i++) await m.click(".logo:visible"); })()]);
  await m.click("#btnAdmin"); const w = await w0(app, "ui/admin.html");
  await w.waitForSelector("#bBack:enabled");
  await w.click("#bBack"); await w.click("#bBack");
  await until(running("0.0.1"), "前の版に戻す"); assert.equal(boot().skip, "0.0.2");
  await sleep(15000); assert.equal(boot().version, "0.0.1", "戻した版は自動で入れ直さない"); console.log("ok 前の版に戻す");

  latest = "0.0.3"; await until(running("0.0.2"), "起動できない 0.0.3 から 0.0.2 に戻る", 240000);
  assert.equal(boot().skip, "0.0.3"); await sleep(10000); assert.equal(boot().version, "0.0.2");
  const log = JSON.parse(fs.readFileSync(path.join(data, "log.json"), "utf8"));
  assert.ok(log.some((x) => x.k === "rescue" && x.from === "0.0.3" && x.to === "0.0.2")); console.log("ok 起動できない版から自動で戻る");

  kill(); await sleep(2000);
  const last = await _electron.launch({ executablePath: exe, args: [] });
  assert.equal(await (await w0(last, "")).evaluate(() => localStorage.getItem("makehyo-nijojo-test")), "keep"); console.log("ok 入れ替えても表のデータが残る");
  kill(); console.log("全部 ok"); process.exit(0);
})().catch((e) => { console.error(e); kill(); process.exit(1); });
