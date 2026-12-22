const test = require("node:test"), assert = require("node:assert");
const c = require("../src/core");
const at = (s) => new Date(s).getTime();

test("OUTは前の日の一覧の n==N", () => {
  const days = { "2026-12-31": { at: 1, rows: [{ r: "302", n: "2/2", t: "ツイン" }, { r: "101", n: "1/1", t: "ツイン" }, { r: "102", n: "1/3", t: "ダブル" }, { r: "", n: "1/1", t: "" }] } };
  assert.deepEqual(c.outsOn(days, "2027-01-01"), { n: 3, rooms: ["101", "302"], noRoom: 1, types: { "ツイン": 2, "タイプ不明": 1 }, at: 1 });
  assert.equal(c.outsOn(days, "2027-01-02"), null);
});
test("0時〜6時は前の日", () => {
  assert.equal(c.bizDay(at("2026-12-22T05:59:00")), "2026-12-21");
  assert.equal(c.bizDay(at("2026-12-22T06:00:00")), "2026-12-22");
});
test("急に0件になっても1回目は前のデータを残す", () => {
  const now = at("2026-12-22T12:00:00"), prev = { at: 1, rows: [{ r: "1" }, { r: "2" }, { r: "3" }] };
  const a = c.mergeDay(prev, "2026-12-22", [], now);
  assert.equal(a.rows.length, 3); assert.equal(a.at, 1);
  assert.equal(c.mergeDay(a, "2026-12-22", [], now).rows.length, 0);
});
test("夜中に早くチェックアウトした部屋を残す。昼は残さない", () => {
  const prev = { at: 1, rows: [{ r: "101", n: "1/1", c: 1 }, { r: "102", n: "1/2", c: 1 }] }, rows = [{ r: "102", n: "1/2", c: 1 }];
  assert.deepEqual(c.mergeDay(prev, "2026-12-21", rows, at("2026-12-22T05:45:00")).rows.map((x) => x.r), ["102", "101"]);
  assert.deepEqual(c.mergeDay(prev, "2026-12-22", rows, at("2026-12-22T12:00:00")).rows.map((x) => x.r), ["102"]);
});
test("次に読む時刻", () => {
  assert.equal(c.nextHourly(at("2026-12-22T05:44:00")), at("2026-12-22T05:45:00"));
  assert.equal(c.nextHourly(at("2026-12-22T23:45:00")), at("2026-12-23T00:45:00"));
  assert.equal(c.retryAt(at("2026-12-22T05:50:00")), at("2026-12-22T05:52:00"));
  assert.equal(c.retryAt(at("2026-12-22T12:00:00")), at("2026-12-22T12:10:00"));
});
test("版の比べ方", () => { assert.ok(c.cmpVer("0.1.10", "0.1.9") > 0); assert.equal(c.cmpVer("1.0.0", "1.0.0"), 0); });
test("起動の記録と戻す先", () => {
  let st = c.bootGood(c.bootStart({}, "0.1.1"));
  assert.equal(st.tries, 0);
  for (let i = 1; i <= 4; i++) { st = c.bootStart(st, "0.1.2"); assert.equal(st.tries, i); }
  assert.equal(c.previousGood(st, "0.1.2"), "0.1.1");
  assert.equal(c.previousGood(st, "0.1.1"), null);
});
