// にせの TMS で本体を動かす：npm run e2e（Linux では xvfb-run -a npm run e2e）
const { _electron } = require("playwright-core");
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const fake = require("./fake-tms");
const shots = process.env.SHOTS;
const until = async (f, what, ms = 40000) => { const t = Date.now(); for (;;) { if (await f()) return; if (Date.now() - t > ms) throw new Error("待っても起きない: " + what); await new Promise((r) => setTimeout(r, 150)); } };

(async () => {
  const srv = await fake.start(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "meiku-"));
  fs.writeFileSync(path.join(dir, "override.json"), JSON.stringify({ tms: srv.url }));
  const json = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { return {}; } };
  const launch = async () => {
    const app = await _electron.launch({ args: [path.join(__dirname, ".."), "--user-data-dir=" + dir, "--no-sandbox"] });
    await until(async () => app.windows().some((w) => w.url().endsWith("ui/index.html")), "画面");
    return { app, w: app.windows().find((w) => w.url().endsWith("ui/index.html")) };
  };
  const admin = async (w) => { for (let i = 0; i < 5; i++) await w.click("#spi"); await w.waitForSelector("#admin[open]"); };
  const errs = [];
  let { app, w } = await launch();
  w.on("pageerror", (e) => errs.push(e)); w.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });

  await until(() => json("status.json").state === "login", "ログインしていないことに気づく");
  assert.match(await w.textContent("#warn"), /ログインが切れています/);
  for (let i = 0; i < 4; i++) await w.click("#spi");
  assert.equal(await w.locator("#admin[open]").count(), 0, "4回では開かない");
  await w.click("#spi"); await w.waitForSelector("#admin[open]");
  const [lw] = await Promise.all([app.waitForEvent("window", { predicate: (p) => p !== w }), w.click('[data-act="login"]')]);
  await lw.waitForSelector("#go"); await lw.click("#go");
  await until(() => json("status.json").state === "ok", "ログインしたらすぐ読む", 90000);
  await until(async () => lw.isClosed(), "ログイン画面が閉じる");
  await until(async () => app.windows().length === 1, "読むウィンドウが残らない");
  console.log("ok ログイン → 60日分");

  const days = json("days.json");
  assert.equal(Object.keys(days).length, 60);
  assert.ok(!JSON.stringify(days).includes("客の名前"), "名前を保存しない");
  for (const d in days) assert.equal(days[d].rows.length, 12, d);
  const { addDays, ymd, outsOn } = require("../src/core"), tm = addDays(ymd(new Date()), 1);
  await until(async () => (await w.textContent("#n1")) === String(outsOn(days, tm).n), "明日の数");
  if (shots) await w.screenshot({ path: path.join(shots, "admin.png") });
  await w.click("#adClose"); await until(async () => !(await w.locator("#admin[open]").count()), "管理が閉じる");
  const row = w.locator("#days li button:enabled").first(); await row.click(); await w.waitForTimeout(500);
  if (shots) await w.screenshot({ path: path.join(shots, "main.png") });
  console.log("ok 数と画面");

  await app.evaluate(({ BrowserWindow }) => { for (const x of BrowserWindow.getAllWindows()) x.close(); });
  await w.waitForTimeout(500);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, "×で閉じても残る");
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
  await app.close().catch(() => {});

  ({ app, w } = await launch());
  const h = srv.hits; await w.click("#read");
  await until(() => srv.hits >= h + 5, "開き直しても読める");
  await until(async () => (await w.textContent("#read")) === "データ更新", "読み終わる");
  assert.equal(json("status.json").state, "ok", "開き直してもログインが続く");
  console.log("ok 開き直してもログインが続く");

  srv.broken = true; await w.click("#read");
  await until(() => json("status.json").state === "fail", "TMSの画面が変わったら失敗と記録");
  assert.equal(await w.locator("#warn").isVisible(), false, "一時的な失敗では知らせない");
  srv.broken = false; srv.expired = true; await w.click("#read");
  await until(() => json("status.json").state === "login", "ログイン切れに気づく");
  assert.equal(await w.locator("#warn").isVisible(), true);
  assert.equal(Object.keys(json("days.json")).length, 60, "失敗しても前のデータを残す");
  srv.expired = false; await w.click("#read");
  await until(() => json("status.json").state === "ok", "もどる");
  await admin(w); await w.click('[data-act="logout"]');
  assert.equal(json("status.json").state, "ok", "1回押しただけではログアウトしない");
  await w.click('[data-act="logout"]'); await until(() => json("status.json").state === "login", "ログアウト");
  await w.click("#adClose"); await until(async () => !(await w.locator("#admin[open]").count()), "閉じる");
  await w.click("#read"); await w.waitForTimeout(1500);
  assert.equal(json("status.json").state, "login", "ログアウトしたら読めない");
  console.log("ok 失敗・ログイン切れ・ログアウト");
  assert.deepEqual(errs, []);
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {}); await app.close().catch(() => {});
  srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log("全部 ok");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
