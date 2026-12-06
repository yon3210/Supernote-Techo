const { dailyDetails } = require("./dailyDetails");
const { nonWorkingShades } = require("./workHours");
const { eventFont, pitch, gray } = require("./paperStyle");
const { dayAppearance } = require("./navigatorModel");
const { almanac } = require("./almanac");
const { dateAt, timeLabel, shift } = require("./calendar");
// Fractions use actual page dimensions. Tune the top inset on the Nomad.
const paper = {
  top: 144 / 1872,
  left: 0.045,
  right: 0.955,
  memo: 632 / 1404,
  bottom: (468 + 36 * pitch) / 1872,
  axisTop: 468 / 1872,
  title: 0.034,
  body: eventFont / 1404,
  small: 0.016,
};
const ui = { title: 32, body: 20, small: 16, padding: 16, gap: 8, tap: 48 };
function timeY(minutes, from, to) {
  return paper.axisTop +
    ((paper.bottom - paper.axisTop) * (minutes / 60 - from)) / (to - from);
}

function dailyShades(key, range = [6, 24], info = {}) {
  const edge = Math.round(paper.memo * 1404);
  if (dayAppearance(key, info.holidays !== false).shaded)
    return [[0, 0, edge, 1872]];
  const [from, to] = range;
  return nonWorkingShades(0, edge, from * 60, to * 60,
    (minute) => Math.round(timeY(minute, from, to) * 1872), info);
}

function sheet(key, rows, width, height, range = [6, 24], info = {}) {
  const items = [];
  function label(text, x, y, right, size, icon, fit = false) {
    if (!text.trim()) return;
    const font = Math.round(width * size);
    const box = {
      left: Math.round(width * x),
      top: Math.round(height * y),
      right: Math.round(width * right),
      bottom: Math.min(height, Math.round(height * y + font * 1.65)),
    };
    items.push({
      text,
      box,
      font,
      icon,
      fit,
    });
  }
  const [from, to] = range;
  const minute = (value) => {
    if (value < +dateAt(key)) return 0;
    if (value >= +dateAt(shift(key, 1))) return 1440;
    const d = new Date(value);
    return d.getHours() * 60 + d.getMinutes();
  };
  const outside = rows.filter(
    (r) =>
      r.allDay ||
      minute(r.start) < from * 60 ||
      minute(r.start) >= to * 60 ||
      minute(r.end) > to * 60,
  );
  const timed = rows.filter(
    (r) =>
      !r.allDay &&
      minute(r.start) < to * 60 &&
      (minute(r.end) > from * 60 || minute(r.start) >= from * 60),
  );
  const all = rows.filter((r) => r.allDay);
  const beyond = outside.filter((r) => !r.allDay);
  label(
    all.length
      ? "終日　" +
          all[0].title +
          (all.length > 1 ? " ほか" + (all.length - 1) + "件" : "")
      : "終日　—",
    paper.left,
    0.185,
    paper.memo - 0.01,
    paper.body,
    all[0]?.calendarIcon,
    true,
  );
  label(
    beyond.length
      ? "時間外　" +
          timeLabel(beyond[0], key) +
          " " +
          beyond[0].title +
          (beyond.length > 1 ? " ほか" + (beyond.length - 1) + "件" : "")
      : !rows.length
        ? info.empty || "予定0件"
        : "",
    paper.left,
    0.211,
    paper.memo - 0.01,
    paper.body,
    beyond[0]?.calendarIcon,
    true,
  );
  function line(x1, y1, x2, y2, color = gray.grid, weight = 1) {
    items.push({
      points: [
        { x: Math.round(x1 * width), y: Math.round(y1 * height) },
        { x: Math.round(x2 * width), y: Math.round(y2 * height) },
      ],
      color,
      weight,
    });
  }
  const step = pitch / 1404;
  if (info.showGrid !== false) {
    const columns = Math.floor((paper.right - paper.memo) / step);
    const right = paper.memo + columns * step;
    for (let col = 0; col <= columns; col++) {
      const x = paper.memo + col * step;
      line(x, paper.top, x, paper.bottom);
    }
    for (let row = 0; row <= Math.round((paper.bottom - paper.top) * 1872 / pitch); row++) {
      const y = paper.top + row * pitch / 1872;
      line(paper.memo, y, right, y);
    }
  }
  line(paper.memo, paper.axisTop, paper.memo, paper.bottom, gray.rule, 1);
  // Issue #11 (2026-12-05): the memo area is free space; the five checkboxes that
  // were drawn at its top are gone. New notes only: an existing note keeps its own
  // background, and schedule updates compare against the template in its manifest.
  const y = (m) => timeY(m, from, to);
  const icons = solarIcons(key, range);
  const ruleEnd = (position) => icons.some(([, center]) =>
    Math.abs(center - position * 1872) <= 17) ? 592 / 1404 : paper.memo;
  for (let hour = from; hour < to; hour++) {
    line(92 / 1404, y(hour * 60), ruleEnd(y(hour * 60)), y(hour * 60), gray.rule);
    label(
      String(hour).padStart(2, "0"),
      36 / 1404,
      y(hour * 60) - 14 / 1872,
      0.13,
      26 / 1404,
    );
    items[items.length - 1].background = true;
  }
  line(92 / 1404, paper.bottom, ruleEnd(paper.bottom), paper.bottom, gray.rule);
  label(
    String(to).padStart(2, "0"),
    36 / 1404,
    paper.bottom - 14 / 1872,
    0.145,
    26 / 1404,
  );
  items[items.length - 1].background = true;
  const laneEnds = [];
  let next = paper.axisTop,
    omitted = 0;
  for (const row of timed) {
    const start = Math.max(from * 60, minute(row.start));
    const end = Math.min(to * 60, minute(row.end));
    if (end > start) {
      let lane = laneEnds.findIndex((last) => last <= start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = end;
      const x = Math.round(width * ((100 + Math.min(lane, 4) * 5) / 1404));
      items.push({
        band: [
          { x, y: Math.round(height * y(start)) },
          { x, y: Math.round(height * y(end)) },
        ],
      });
    }
    const top = Math.max(next, y(Math.max(from * 60, minute(row.start))));
    if (top > paper.bottom - 0.02) {
      omitted++;
      continue;
    }
    label(
      (row.start < +dateAt(key) ? "続 " : "") + row.title,
      118 / 1404,
      top,
      592 / 1404,
      paper.body,
      row.calendarIcon,
      true,
    );
    next = top + (width * paper.body + 7) / height;
  }
  if (omitted)
    label("ほか" + omitted + "件", 0.17, paper.bottom - 32 / 1872, paper.memo, paper.small);
  return items;
}
function solarIcons(key, range = [6, 24]) {
  const [from, to] = range;
  const { sunrise, sunset } = dailyDetails(key);
  return [[sunrise, false], [sunset, true]]
    .filter(([minute]) => minute >= from * 60 && minute <= to * 60)
    .map(([minute, filled]) => [611, Math.round(timeY(minute, from, to) * 1872), filled]);
}

function header(key, holidays = true) {
  const [year, month, day] = key.split("-");
  const { ordinal, days } = dailyDetails(key);
  return {
    dayProgress: ordinal + "/" + days,
    daysRemaining: "残り" + (days - ordinal) + "日",
    year,
    englishMonth: ["January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December"][Number(month) - 1],
    month: String(Number(month)),
    day: String(Number(day)),
    weekday: "日月火水木金土"[dateAt(key).getDay()],
    calendar: almanac(key),
    ...dayAppearance(key, holidays),
  };
}
module.exports = { paper, ui, sheet, header, dailyShades, solarIcons };
