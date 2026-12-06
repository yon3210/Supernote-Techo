const { nonWorkingShades } = require("./workHours");
const { weekOf } = require("./monthly");
const { almanac } = require("./almanac");

// 36 half-hours fit beneath the header and all-day area on portrait Nomad.
const { dateAt, entriesForDay, shift, timeLabel } = require("./calendar");
const { dayAppearance } = require("./navigatorModel");
const { eventFont, pitch, gray: palette } = require("./paperStyle");

const grid = { left: 75, top: 360, pitch, columnsPerDay: 7 };
function weekPaper(day, data, weekend = false, holidays = true, workSettings) {
  const week = weekOf(day);
  const { left, top, pitch, columnsPerDay } = grid;
  const columns = columnsPerDay * (weekend ? 2 : 5);
  const right = left + columns * pitch;
  const bottom = top + 36 * pitch;
  const lines = [],
    captions = [],
    labels = [],
    bands = [],
    shades = [];
  const title = (
    value,
    x,
    y,
    size,
    serif = false,
    gray = palette.ink,
    alignRight = false,
  ) => captions.push([value, x, y, size, gray, serif, alignRight]);
  const headingDate = dateAt(week.monday);
  const headingRight = left + columnsPerDay * 5 * pitch;
  title(
    headingDate.toLocaleString("en-US", { month: "long" }) +
      " " +
      headingDate.getFullYear(),
    left,
    159,
    38,
    true,
  );
  title("Week " + week.isoWeek, headingRight, 159, 44, true, palette.ink, true);
  const shortDate = (date) => date.slice(5).replace("-", "/");
  title(
    shortDate(week.monday) + " 〜 " + shortDate(week.days[6]),
    left,
    196,
    24,
    false,
    palette.secondary,
  );
  const label = (text, left, top, icon) =>
    labels.push({
      text,
      icon,
      font: eventFont,
      box: { left, top, right: left + 210, bottom: top + 36 },
    });
  const minute = (value, date) => {
    const time = new Date(value);
    if (value < +dateAt(date)) return 0;
    if (value >= +dateAt(shift(date, 1))) return 1440;
    return time.getHours() * 60 + time.getMinutes();
  };
  const axis = (minutes) => Math.round(top + ((minutes - 360) * pitch) / 30);
  for (let hour = 6; hour <= 24; hour++)
    title(String(hour).padStart(2, "0"), 20, axis(hour * 60) + 9, 26);
  week.days.slice(weekend ? 5 : 0, weekend ? 7 : 5).forEach((date, index) => {
    const x = left + index * columnsPerDay * pitch;
    const calendar = almanac(date);
    const { holiday, shaded } = dayAppearance(date, holidays);
    if (shaded)
      shades.push([x, top - 4 * pitch, x + columnsPerDay * pitch, bottom]);
    else
      shades.push(...nonWorkingShades(x, x + columnsPerDay * pitch, 360, 1440, axis, workSettings));
    if (holiday) title(holiday, x + 65, 249, 17);
    const edge = x + columnsPerDay * pitch - 12;
    title(String(Number(date.slice(-2))), x + 12, 262, 44, true);
    title(
      "月火水木金土日"[index + (weekend ? 5 : 0)],
      edge,
      251,
      30,
      false,
      35,
      true,
    );
    if (calendar) {
      title(calendar.term, x + 12, 286, 18, false, palette.secondary);
      title(
        [calendar.moon, calendar.rokuyo].filter(Boolean).join(" "),
        edge,
        286,
        18,
        false,
        palette.secondary,
        true,
      );
    }
    const outside = [],
      timed = [];
    for (const event of typeof data === "function"
      ? data(date)
      : entriesForDay(data, date)) {
      const start = minute(event.start, date),
        end = minute(event.end, date);
      if (event.allDay || start < 360 || end > 1440 || end <= 360)
        outside.push(event);
      if (!event.allDay && end > 360 && start < end)
        timed.push({ event, start: Math.max(360, start), end });
    }
    if (outside.length)
      label(
        outside[0].allDay
          ? "終日 " + outside[0].title
          : "時間外 " + timeLabel(outside[0], date) + " " + outside[0].title,
        x + 8,
        292,
        outside[0].calendarIcon,
      );
    if (outside.length > 1) {
      const extraAllDay = outside
        .slice(1)
        .filter((event) => event.allDay).length;
      const extraOutside = outside.length - 1 - extraAllDay;
      const types = [
        extraAllDay ? "終" + extraAllDay : "",
        extraOutside ? "外" + extraOutside : "",
      ]
        .filter(Boolean)
        .join(" ");
      label("ほか" + (outside.length - 1) + "件 " + types, x + 8, 326);
    }
    const lanes = [];
    let next = top,
      omitted = 0;
    for (const { event, start, end } of timed) {
      const y = Math.max(Math.min(axis(start), bottom - 36), next);
      let lane = lanes.findIndex((value) => value <= start);
      if (lane < 0) lane = lanes.length;
      if (lane >= 4 || y + 36 > bottom) {
        omitted++;
        continue;
      }
      lanes[lane] = end;
      const bx = x + 5 + lane * 5;
      bands.push({
        band: [
          { x: bx, y: axis(start) },
          { x: bx, y: axis(end) },
        ],
      });
      label(
        (event.start < +dateAt(date) ? "続 " : "") + event.title,
        x + 18,
        y,
        event.calendarIcon,
      );
      next = y + 36;
    }
    if (omitted) label("ほか" + omitted + "件", x + 8, bottom + 4);
  });
  for (let col = 0; col <= columns; col++) {
    const x = left + col * pitch;
    const boundary = col % columnsPerDay === 0;
    lines.push([
      x,
      boundary ? top - 4 * pitch : top,
      x,
      bottom,
      boundary ? palette.secondary : palette.grid,
      boundary ? 2 : 1,
    ]);
  }
  for (let row = 0; row <= 36; row++) {
    const y = top + row * pitch;
    lines.push([
      left,
      y,
      right,
      y,
      row % 2 === 0 ? palette.rule : palette.grid,
      1,
    ]);
  }
  if (weekend) {
    const memoRight = right + 3 * columnsPerDay * pitch;
    const memoTop = top - 4 * pitch;
    for (let x = right + pitch; x <= memoRight; x += pitch)
      lines.push([x, memoTop, x, bottom, palette.grid, 1]);
    for (let y = memoTop; y <= bottom; y += pitch)
      lines.push([right, y, memoRight, y, palette.grid, 1]);
  }
  return {
    ...week,
    lines,
    header: {
      captions,
      shades,
      weekly: true,
    },
    labels,
    bands,
    dates: week.days.map((date) => ({ date, calendar: almanac(date) })),
  };
}

module.exports = { weekPaper };
