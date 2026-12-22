// userData の JSON。書いている途中で電源が切れても壊れないように、別名で書いてから置き換える
const { app } = require("electron");
const fs = require("fs"), path = require("path");
const file = (name) => path.join(app.getPath("userData"), name);
function readJson(name, def) {
  try { return JSON.parse(fs.readFileSync(file(name), "utf8")); } catch (e) {
    if (e.code !== "ENOENT") try { fs.renameSync(file(name), file(name + ".broken")); } catch (e2) {}
    return def;
  }
}
function writeJson(name, v) {
  fs.mkdirSync(app.getPath("userData"), { recursive: true });
  const tmp = file(name + ".tmp"), fd = fs.openSync(tmp, "w");
  try { fs.writeSync(fd, JSON.stringify(v)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file(name));
}
module.exports = { readJson, writeJson };
