// にせの TMS で本体を動かす：npm run e2e（Linux では xvfb-run -a npm run e2e）
const { _electron } = require("playwright-core");
const fs = require("fs"), os = require("os"), path = require("path"), assert = require("assert");
const fake = require("./fake-tms");
const shots = process.env.SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const until = async (f, what, ms = 40000) => { const t = Date.now(); for (;;) { if (await f()) return; if (Date.now() - t > ms) throw new Error("待っても起きない: " + what); await new Promise((r) => setTimeout(r, 150)); } };

(async () => {
  const srv = await fake.start(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "meiku-"));
  fs.writeFileSync(path.join(dir, "override.json"), JSON.stringify({ tms: srv.url }));
  const json = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch (e) { return {}; } };
  const byUrl = (app, p) => app.windows().find((w) => w.url().startsWith("app://meiku/" + p));
  const launch = async () => {
    const app = await _electron.launch({ args: [path.join(__dirname, ".."), "--user-data-dir=" + dir, "--no-sandbox"] });
    await until(async () => app.windows().some((w) => w.url() === "app://meiku/"), "画面");
    const w = app.windows().find((x) => x.url() === "app://meiku/");
    await app.evaluate(({ dialog }) => { global.said = []; dialog.showMessageBoxSync = (win, o) => { global.said.push(o.message); return 0; }; }); // 何を押しても OK
    w.on("pageerror", (e) => errs.push(e)); w.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    return { app, w };
  };
  const errs = [], st = () => json("status.json").state;
  const spi = async (w) => { await Promise.all([w.waitForNavigation(), (async () => { for (let i = 0; i < 5; i++) await w.click(".logo:visible"); })()]); await w.waitForSelector("#btnAdmin:visible"); };
  const admin = async (app, w) => { await w.click("#btnAdmin"); await until(async () => byUrl(app, "ui/admin.html"), "管理"); return byUrl(app, "ui/admin.html"); };
  const shot = async (w, f) => { if (shots) { await w.waitForTimeout(500); await w.screenshot({ path: path.join(shots, f) }); } };
  let { app, w } = await launch();

  await until(() => st() === "login", "ログインしていないことに気づく");
  assert.equal(await w.locator("#btnAdmin").isVisible(), false, "ふだんは管理が見えない");
  await w.locator(".room", { hasText: "301" }).first().click(); await shot(w, "1-連泊表.png");
  await spi(w);
  assert.equal(await w.evaluate(() => state["301"]), "out", "入力が残る");
  let a = await admin(app, w); await shot(a, "2-管理.png");
  const [lw] = await Promise.all([app.waitForEvent("window", { predicate: (p) => p !== a }), a.click('[data-act="login"]')]);
  await lw.waitForSelector("#go"); await lw.click("#go"); await lw.waitForSelector("#shop");
  await until(() => st() === "fail", "店を選ぶまでは読めない"); assert.equal(lw.isClosed(), false, "読めるまでログイン画面は閉じない");
  assert.match(json("log.json").at(-1).e, /「店の選択」/); await lw.click("#shop");
  await until(() => st() === "ok", "ログインしたらすぐ読む", 90000);
  await until(async () => lw.isClosed(), "ログイン画面が閉じる");
  await until(async () => app.windows().length === 2, "読むウィンドウが残らない");
  await a.close();
  const days = json("days.json");
  assert.equal(Object.keys(days).length, 60);
  assert.ok(!JSON.stringify(days).includes("客の名前"), "名前を保存しない");
  for (const d in days) assert.equal(days[d].rows.length, 12, d);
  console.log("ok ログイン → 60日分");

  await w.waitForFunction(() => X2.tms && Object.keys(X2.tms.days).length >= 59, null, { timeout: 20000 });
  const { addDays, ymd, outsOn } = require("../src/core"), tm = addDays(ymd(new Date()), 1);
  assert.equal(await w.evaluate((d) => outsAny(d).n, tm), outsOn(days, tm).n, "ページにも同じ数");
  for (const t of ["full", "out", "linen"]) { await w.click("#t-" + t); await shot(w, "3-" + t + ".png"); }
  await w.click("#t-make"); await w.click("#btnTms");
  await until(() => app.evaluate(() => global.said.some((m) => /上書きしますか/.test(m))), "データ更新 → 確認");
  await until(async () => (await w.evaluate(() => Object.values(state).filter((x) => x === "out").length)) > 0, "連泊表に入る");
  console.log("ok 裏で読んだ数がページに入る・データ更新");

  await w.evaluate(() => { sheets = [{ name: "スタッフ1" }, { name: "スタッフ2" }]; assign = {}; buildStaffs(); autoAssign(); save(); render(); });
  for (const [pm, name] of [["main", "メイク表"], ["staff", "メイクスタッフ用"], ["out", "OUT数"], ["order", "発注書"]]) {
    await w.evaluate((x) => doPrint(x), pm);
    await until(async () => byUrl(app, "ui/print.html"), "印刷の画面 " + pm); const p = byUrl(app, "ui/print.html");
    await p.waitForFunction(() => document.getElementById("p").options.length || document.getElementById("err").textContent);
    const url = await p.evaluate(() => new URLSearchParams(location.search).get("pdf"));
    const got = await p.evaluate(async (u) => { try { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); return b.length; } catch (e) { return String(e); } }, url).catch((e) => String(e));
    const pdfs = await app.evaluate(async ({ BrowserWindow }) => {
      const ws = BrowserWindow.getAllWindows(), o = { preferCSSPageSize: true, printBackground: false }, f = (x) => ws.find((y) => x(y.webContents.getURL()));
      const A = await f((u) => /print\/\d+\.html$/.test(u)).webContents.printToPDF(o), B = await f((u) => u === "app://meiku/").webContents.printToPDF(o);
      return [A.toString("base64"), B.toString("base64")];
    });
    if (shots) { pdfs.forEach((x, i) => fs.writeFileSync(path.join(shots, name + (i ? "-ページから" : "-プログラム") + ".pdf"), Buffer.from(x, "base64"))); if (pm === "main") await shot(p, "4-印刷.png"); }
    const pages = (x) => (Buffer.from(x, "base64").toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
    assert.equal(pages(pdfs[0]), 1, name + "は1ページ"); assert.equal(pages(pdfs[1]), 1);
    await p.click("#x").catch(() => {}); await until(async () => !byUrl(app, "ui/print.html"), "閉じる");
  }
  await until(async () => (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, "印刷の窓が残らない");
  console.log("ok 印刷 4種類");

  await app.evaluate(({ BrowserWindow }) => { for (const x of BrowserWindow.getAllWindows()) x.close(); });
  await until(async () => !(await w.locator("#btnAdmin").isVisible().catch(() => true)), "×で閉じると、出したタブは隠れる");
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1, "×で閉じても残る");
  await w.waitForFunction(() => document.readyState === "complete" && !document.documentElement.classList.contains("still"));
  const saved = await w.evaluate(() => localStorage.getItem(KEY));
  await app.evaluate(({ app: x }) => x.quit()).catch(() => {}); await app.close().catch(() => {});

  ({ app, w } = await launch());
  assert.equal(await w.evaluate(() => localStorage.getItem(KEY)), saved, "開き直しても表が残る");
  await spi(w); const h = srv.hits; await w.click("#btnTms");
  await until(() => srv.hits >= h + 5 && st() === "ok", "開き直してもログインが続く");
  await until(async () => !(await w.evaluate(() => tmsBusy)), "読み終わる");
  console.log("ok 開き直しても表とログインが残る");

  srv.broken = true; await w.click("#btnTms");
  await until(() => st() === "fail", "TMSの画面が変わったら失敗と記録", 60000);
  await until(async () => !(await w.evaluate(() => tmsBusy)), "読み終わる");
  assert.match(json("log.json").at(-1).e, /HTTP200 \/rsv\/sch\/ jq0 resv0/, "失敗の様子が記録に残る");
  srv.broken = false; await w.click("#btnTms"); await until(() => st() === "ok", "もどる");
  await until(async () => !(await w.evaluate(() => tmsBusy)), "読み終わる");
  a = await admin(app, w); await a.click('[data-act="logout"]');
  assert.equal(st(), "ok", "1回押しただけではログアウトしない");
  await a.click('[data-act="logout"]'); await until(() => st() === "login", "ログアウト");
  assert.equal(Object.keys(json("days.json")).length, 60, "前のデータは残す");
  await w.waitForSelector("#tmsr[data-login]");
  console.log("ok 失敗・ログアウト");
  assert.deepEqual(errs, []);
  await app.evaluate(({ app: x }) => x.quit()).catch(() => {}); await app.close().catch(() => {});
  srv.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log("全部 ok");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
