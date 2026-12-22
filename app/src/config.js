// 設定。userData の override.json があれば上書きする（テスト用。ふだんは置かない）
const { app } = require("electron");
const fs = require("fs"), path = require("path");
const cfg = {
  tms: "https://v4.tms.ninehours.co.jp",
  // GitHub の Releases。<releases>/latest/download/latest.yml と <releases>/download/app-v<版>/latest.yml を見る
  releases: "https://github.com/kyouuuuu2-cpu/meiku-hyo-nijojo/releases",
  healthyMs: 60e3,        // 起動してこの時間落ちなければ「動く版」と記録する
  updateFirstMs: 2 * 60e3,
  updateEveryMs: 30 * 60e3,
  idleSec: 5 * 60         // パソコンがこの時間さわられていなければ、自動で更新してよい
};
try { Object.assign(cfg, JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "override.json"), "utf8"))); } catch (e) {}
module.exports = cfg;
