// Keep civil dates independent of UTC offsets when navigating days.
const ICAL = require("ical.js");
const moment = require("moment-timezone");

function dayKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((v, i) => String(v).padStart(i ? 2 : 4, "0"))
    .join("-");
}
function dateAt(key) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key))
    throw Error("日付はYYYY-MM-DDで入力してください");
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (dayKey(date) !== key) throw Error("存在する日付を指定してください");
  return date;
}
function shift(key, days) {
  const date = dateAt(key);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}
function caption(key) {
  const date = dateAt(key);
  return key.replace(/-/g, "/") + "（" + "日月火水木金土"[date.getDay()] + "）";
}
const windowsZones = {
  "Tokyo Standard Time": "Asia/Tokyo",
  "Pacific Standard Time": "America/Los_Angeles",
  "Eastern Standard Time": "America/New_York",
  "GMT Standard Time": "Europe/London",
};
function instant(time, tzid) {
  if (!time.isDate && time.zone && time.zone.tzid !== "floating")
    return time.toJSDate().getTime();
  const fields = [
    time.year,
    time.month - 1,
    time.day,
    time.hour,
    time.minute,
    time.second,
  ];
  if (!time.isDate && tzid) {
    const zone = windowsZones[tzid] || tzid;
    if (!moment.tz.zone(zone)) throw Error("未対応のタイムゾーン");
    return moment.tz(fields, zone).valueOf();
  }
  return new Date(...fields).getTime();
}
function propZone(component, name) {
  return component.getFirstProperty(name)?.getParameter("tzid");
}
function parseCalendar(text) {
  const input = text.replace(/^\uFEFF/, "").trim();
  if (
    !/^BEGIN:VCALENDAR(?:\r?\n)/i.test(input) ||
    !/END:VCALENDAR$/i.test(input)
  )
    throw Error("ICS形式を確認してください");
  const data = ICAL.parse(input);
  const cal = new ICAL.Component(data);
  if (cal.name !== "vcalendar") throw Error("カレンダーを読み込めません");
  if (
    cal.getFirstSubcomponent("vfreebusy") &&
    !cal.getFirstSubcomponent("vevent")
  )
    throw Error("空き時間のみのICSには対応していません");
  for (const item of cal.getAllSubcomponents("vevent")) {
    if (String(cal.getFirstPropertyValue("method")).toUpperCase() === "CANCEL")
      item.updatePropertyWithValue("status", "CANCELLED");
    if (item.getFirstProperty("recurrence-id")?.getParameter("range"))
      throw Error("範囲指定の繰返し変更には対応していません");
    const event = new ICAL.Event(item);
    if (!event.uid) throw Error("予定の識別子がありません");
    if (item.getFirstPropertyValue("status") === "CANCELLED") continue;
    if (!event.startDate) throw Error("予定の開始日時がありません");
    const start = instant(event.startDate, propZone(item, "dtstart"));
    const end = instant(
      event.endDate,
      propZone(item, "dtend") || propZone(item, "dtstart"),
    );
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
      throw Error("予定の日時が不正です");
    if (event.isRecurring()) event.iterator().next();
  }
  return data;
}
function occurrenceKey(raw, calendar) {
  const item = new ICAL.Component(raw, new ICAL.Component(calendar));
  const id = item.getFirstPropertyValue("recurrence-id");
  return id ? occurrenceId(id, propZone(item, "recurrence-id")) : "";
}
function occurrenceId(time, zone) {
  if (time.isDate || (!zone && time.zone.tzid === "floating"))
    return time.toString();
  return String(instant(time, zone));
}
function entriesInRange(data, firstDay, lastDay, calendarId = "local-1") {
  if (!data) return [];
  const lower = +dateAt(firstDay);
  const upper = +dateAt(shift(lastDay, 1));
  const rows = [];
  const components = new ICAL.Component(data).getAllSubcomponents("vevent");
  const cancelled = new Set(
    components
      .filter(
        (c) =>
          !c.hasProperty("recurrence-id") &&
          c.getFirstPropertyValue("status") === "CANCELLED",
      )
      .map((c) => c.getFirstPropertyValue("uid")),
  );
  const overrides = new Map();
  for (const c of components) {
    const id = c.getFirstPropertyValue("recurrence-id");
    if (id)
      overrides.set(
        c.getFirstPropertyValue("uid") +
          "/" +
          occurrenceId(id, propZone(c, "recurrence-id")),
        c,
      );
  }
  function append(event, start, end) {
    if (start < upper && (end > lower || (start === end && start >= lower))) {
      rows.push({
        calendarId,
        uid: event.uid,
        start,
        end,
        allDay: event.startDate.isDate,
        title: event.summary || "件名なし",
      });
    }
  }
  for (const c of components) {
    if (
      cancelled.has(c.getFirstPropertyValue("uid")) ||
      c.getFirstPropertyValue("status") === "CANCELLED"
    )
      continue;
    const event = new ICAL.Event(c, { exceptions: [] });
    const zone = propZone(c, "dtstart");
    if (!event.isRecurring() || event.isRecurrenceException()) {
      append(
        event,
        instant(event.startDate, zone),
        instant(event.endDate, propZone(c, "dtend") || zone),
      );
      continue;
    }
    const iterator = event.iterator();
    let count = 0;
    for (
      let occurrence = iterator.next();
      occurrence;
      occurrence = iterator.next()
    ) {
      const start = instant(occurrence, zone);
      if (start >= upper) break;
      if (++count > 100000)
        throw Error("繰返し件数が多いためICSの出力期間を短くしてください");
      if (overrides.has(event.uid + "/" + occurrenceId(occurrence, zone)))
        continue;
      const end = occurrence.clone();
      end.addDuration(event.duration);
      append(event, start, instant(end, zone));
    }
  }
  return rows.sort(
    (a, b) =>
      Number(b.allDay) - Number(a.allDay) || a.start - b.start || a.end - b.end,
  );
}
function entriesForDay(data, key, calendarId) {
  return entriesInRange(data, key, key, calendarId);
}
function timeLabel(row, key) {
  if (row.allDay) return "終日";
  const clock = (value) => {
    const date = new Date(value);
    return [date.getHours(), date.getMinutes()]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
  };
  return (
    (row.start < +dateAt(key) ? "前日〜" : clock(row.start) + "〜") +
    (row.end >= +dateAt(shift(key, 1)) ? "24:00" : clock(row.end))
  );
}
module.exports = {
  occurrenceKey,
  dayKey,
  dateAt,
  shift,
  caption,
  parseCalendar,
  entriesForDay,
  entriesInRange,
  timeLabel,
};
