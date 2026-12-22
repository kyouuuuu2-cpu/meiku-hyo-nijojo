// 画面にも Electron にも関係しない計算だけ（test/core.test.js で確かめる）
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const addDays = (s, n) => { const d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return ymd(d); };

// 夜勤の日（営業日）：0時〜6時は前の日として扱う
const BIZ_CUTOFF_H = 6;
const bizDay = (t) => ymd(new Date(t - BIZ_CUTOFF_H * 3600e3));

const nights = (x) => String(x.n || "").split("/").map(Number);
const isOut = (x) => { const q = nights(x); return !!q[0] && q[0] === q[1]; }; // 何泊目＝何泊 → 次の日OUT

// 日付 X のOUT＝X−1 の一覧で n==N。一覧がなければ null（0件とは違う）
function outsOn(days, X) {
  const day = days[addDays(X, -1)];
  if (!day) return null;
  const rooms = [], types = {};
  let n = 0;
  for (const x of day.rows) {
    if (!isOut(x)) continue;
    n++;
    if (x.r) rooms.push(x.r);
    const t = x.t || "タイプ不明";
    types[t] = (types[t] || 0) + 1;
  }
  return { n, rooms: rooms.sort(), noRoom: n - rooms.length, types, at: day.at };
}

// 読んだ1日分を、前に読んだものと合わせる。返り値をそのまま保存する
function mergeDay(prev, d, rows, now) {
  // 急に0件になったら、TMSの表示の失敗かもしれない。1回目は前のデータを残し、次も0件なら本当に0件とする
  if (!rows.length && prev && prev.rows.length > 2 && !prev.z) return { ...prev, z: 1 };
  // 夜中（0〜6時）に早くチェックアウトした部屋は一覧から消える。その日のOUTなので残す
  if (prev && d === bizDay(now) && ymd(new Date(now)) !== d) {
    const has = new Set(rows.map((y) => y.r));
    rows = rows.concat(prev.rows.filter((y) => y.c && y.r && isOut(y) && !has.has(y.r)));
  }
  return { at: now, rows };
}

// 次に読む時刻。ふだんは毎時45分（夜勤の日が変わる6時の前、5:45 にも読める）
function nextHourly(now) {
  const t = new Date(now);
  t.setMinutes(45, 0, 0);
  if (t.getTime() <= now) t.setHours(t.getHours() + 1);
  return t.getTime();
}
// 失敗したら10分後。10分待つと6時をまたいで前の夜の一覧が読めなくなるときは2分後
const RETRY_MAX = 5;
const retryAt = (now) => now + (bizDay(now + 11 * 60e3) !== bizDay(now) ? 2 : 10) * 60e3;

function cmpVer(a, b) {
  const p = String(a).split(".").map(Number), q = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((p[i] || 0) !== (q[i] || 0)) return (p[i] || 0) - (q[i] || 0);
  return 0;
}

// 起動の記録 boot.json：{version, tries:続けて起動に失敗した回数, good:[動いた版。新しい順], skip:自動では入れない版}
const TRIES_MAX = 3;
const bootStart = (st, v) => ({ good: [], skip: null, ...st, version: v, tries: st.version === v ? (st.tries || 0) + 1 : 1 });
const bootGood = (st) => ({ ...st, tries: 0, good: [st.version, ...st.good.filter((x) => x !== st.version)].slice(0, 5) });
// 戻す先：今の版より古い、動いたことのある版のうちいちばん新しいもの
const previousGood = (st, v) => (st.good || []).filter((x) => cmpVer(x, v) < 0).sort((a, b) => cmpVer(b, a))[0] || null;

module.exports = { ymd, addDays, bizDay, outsOn, mergeDay, nextHourly, retryAt, RETRY_MAX, cmpVer, bootStart, bootGood, previousGood, TRIES_MAX };
