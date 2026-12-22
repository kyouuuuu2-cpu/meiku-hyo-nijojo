// 読んだデータと記録の保存場所。次の段階（Googleの表・スマホとの同期・操作の記録）は、
// ここの "days" / "log" イベントを受けて送る
const { EventEmitter } = require("events");
const { readJson, writeJson } = require("./files");
const { addDays, bizDay, mergeDay } = require("./core");
const KEEP_DAYS = 400, LOG_MS = 90 * 864e5;

class Store extends EventEmitter {
  constructor() {
    super();
    // days["2026-12-22"] = その日の一覧 {at, rows:[{r:部屋, n:何泊目/何泊, t:プランの[ ]の文字, c:チェックイン済み}]}
    this.days = readJson("days.json", {});
    this.log = readJson("log.json", []);
    // {state:"ok"|"login"|"fail", at, okAt, fullAt}
    this.st = readJson("status.json", {});
  }
  // list = [{d, rows}]
  saveDays(list, now = Date.now()) {
    for (const x of list) this.days[x.d] = mergeDay(this.days[x.d], x.d, x.rows, now);
    const lim = addDays(bizDay(now), -KEEP_DAYS);
    for (const k of Object.keys(this.days)) if (k < lim) delete this.days[k];
    writeJson("days.json", this.days);
    this.emit("days", list.map((x) => x.d));
  }
  setStatus(p) { this.st = { ...this.st, ...p }; writeJson("status.json", this.st); this.emit("status"); }
  // k＝種類（read / login / logout / update / rollback / crash）
  addLog(e) {
    const x = { t: Date.now(), ...e };
    this.log = this.log.filter((y) => y.t > x.t - LOG_MS);
    this.log.push(x);
    writeJson("log.json", this.log);
    this.emit("log", x);
  }
}
module.exports = { Store };
