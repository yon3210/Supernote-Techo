const { monthWeeks } = require("./monthly");
const { almanac } = require("./almanac");
const { entriesForDay } = require("./calendar");
const { dayAppearance } = require("./navigatorModel");
const { eventFont, pitch, gray: palette } = require("./paperStyle");

const english =
  "January February March April May June July August September October November December".split(
    " ",
  );
const japanese =
  "睦月 如月 弥生 卯月 皐月 水無月 文月 葉月 長月 神無月 霜月 師走".split(" ");
function monthNames(day) {
  const index = Number(day.slice(5, 7)) - 1;
  return english[index] + "　" + japanese[index];
}
function monthPaper(day, data, holidays = true) {
  const weeks = monthWeeks(day);
  const lines = [],
    captions = [],
    shades = [],
    labels = [];
  const left = 36,
    top = 303,
    width = (37 * pitch) / 7,
    right = left + 37 * pitch,
    safeBottom = 1725,
    row = Math.floor((safeBottom - top) / 6);
  const bottom = top + weeks.length * row;
  const line = (x, y, r, b, gray = palette.rule) =>
    lines.push([x, y, r, b, gray, 1]);
  const text = (
    value,
    x,
    y,
    size,
    gray = palette.ink,
    serif = false,
    rightAligned = false,
  ) => captions.push([String(value), x, y, size, gray, serif, rightAligned]);
  text(day.slice(0, 4), left, 149, 34, palette.ink, true);
  text(Number(day.slice(5, 7)), left, 243, 104, palette.ink, true);
  const monthIndex = Number(day.slice(5, 7)) - 1;
  text(english[monthIndex], 250, 198, 38, palette.ink, true);
  text(japanese[monthIndex], 250, 237, 27, palette.secondary);
  for (let c = 0; c < 7; c++) {
    const x = left + Math.round(c * width);
    text("月火水木金土日"[c], x + 80, top - 14, 31);
    line(x, top, x, bottom);
  }
  line(right, top, right, bottom);
  weeks.forEach((week, r) => {
    const y = top + r * row;
    line(left, y, right, y);
    week.days.forEach((date, c) => {
      const x = left + Math.round(c * width);
      const cal = almanac(date);
      const edge = left + Math.round((c + 1) * width);
      const { holiday, shaded } = dayAppearance(date, holidays);
      if (shaded) shades.push([x, y, edge, y + row]);
      if (holiday) {
        const start = x + 62;
        const size = 17;
        const chars = Array.from(holiday);
        const limit = Math.floor((edge - start - 8) / size);
        const caption =
          chars.length > limit
            ? chars.slice(0, limit - 1).join("") + "…"
            : holiday;
        text(caption, start, y + 43, size);
      }

      text(
        Number(date.slice(-2)),
        x + 16,
        y + 46,
        36,
        date.slice(0, 7) === day.slice(0, 7) ? palette.ink : palette.secondary,
        true,
      );
      if (cal) {
        text(cal.term, x + 10, y + row - 12, 17, palette.secondary);
        text(
          (cal.moon ? cal.moon + " " : "") + cal.rokuyo,
          edge - 10,
          y + row - 12,
          17,
          palette.secondary,
          false,
          true,
        );
      }
      const events =
        typeof data === "function" ? data(date) : entriesForDay(data, date);
      const capacity = Math.floor((row - 54 - 29) / 38);
      const count = Math.min(capacity, events.length);
      for (let i = 0; i < count; i++) {
        const value =
          i === capacity - 1 && events.length > capacity
            ? "ほか" + (events.length - i) + "件"
            : events[i].title || "（件名なし）";
        labels.push({
          text: value,
          icon:
            i === capacity - 1 && events.length > capacity
              ? undefined
              : events[i].calendarIcon,
          box: {
            left: x + 5,
            right: edge - 4,
            top: y + 54 + 38 * i,
            bottom: y + 92 + 38 * i,
          },
          font: eventFont,
        });
      }
    });
  });
  line(left, bottom, right, bottom);
  if (weeks.length < 6) {
    const memo = bottom + 25,
      step = pitch;
    for (let c = 0; c <= (right - left) / pitch; c++)
      line(
        left + c * step,
        memo,
        left + c * step,
        memo + Math.floor((safeBottom - memo) / step) * step,
        palette.grid,
      );
    for (let y = memo; y <= safeBottom; y += step)
      line(left, y, right, y, palette.grid);
  }
  return { lines, header: { captions, shades }, labels, titleInset: 24 };
}
module.exports = { monthPaper, monthNames };
