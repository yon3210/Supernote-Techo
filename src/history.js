// jCal components retain the recurrence and timezone definitions from the ICS.
const { dayKey, dateAt, occurrenceKey } = require("./calendar");
const value = (c, name) => c[1].find((p) => p[0] === name)?.[3];
function replace(old, next) {
  const a = Number(value(old, "sequence") || 0),
    b = Number(value(next, "sequence") || 0);
  if (a !== b) return b > a;
  for (const field of ["last-modified", "dtstamp"]) {
    const previous = value(old, field),
      incoming = value(next, field);
    if (!previous && !incoming) continue;
    if (!/Z$/.test(previous) || !/Z$/.test(incoming)) return false;
    if (previous !== incoming) return incoming > previous;
    // Equal modification dates describe the same revision even if exported later.
    break;
  }
  return value(next, "status") === "CANCELLED";
}
function seriesDefinition(c) {
  const properties = c[1].filter((p) =>
    ["rrule", "rdate", "exdate"].includes(p[0]),
  );
  if (properties.length) properties.push(c[1].find((p) => p[0] === "dtstart"));
  return JSON.stringify(properties);
}
function merge(old, fresh) {
  const components = new Map();
  for (const cal of [old, fresh].filter(Boolean)) {
    for (const component of cal[2]) {
      const type = component[0];
      if (type !== "vevent" && type !== "vtimezone") continue;
      const key =
        type === "vtimezone"
          ? JSON.stringify([type, value(component, "tzid")])
          : JSON.stringify([
              type,
              value(component, "uid"),
              occurrenceKey(component, cal),
            ]);
      const previous = components.get(key);
      if (!previous) components.set(key, component);
      else if (type === "vevent" && replace(previous, component)) {
        // A clipped series cannot safely redefine the occurrences of earlier exports.
        if (
          value(component, "status") !== "CANCELLED" &&
          seriesDefinition(previous) !== seriesDefinition(component) &&
          value(previous, "status") !== "CANCELLED"
        )
          continue;
        let updated = component;
        if (!value(component, "summary") && value(previous, "summary"))
          updated = [
            type,
            [...component[1], previous[1].find((p) => p[0] === "summary")],
            component[2],
          ];
        components.set(key, updated);
      }
    }
  }
  return [
    "vcalendar",
    fresh[1].filter((p) => p[0] !== "method"),
    Array.from(components.values()),
  ];
}
function clipCoverage(data) {
  function localDay(name) {
    const raw = String(value(data, name) || "").replace(/[-:]/g, "");
    const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/.exec(raw);
    if (!m) return null;
    const day = m[1] + "-" + m[2] + "-" + m[3];
    try {
      dateAt(day);
    } catch {
      return null;
    }
    if (!m[4]) return day;
    if (+m[4] > 23 || +m[5] > 59 || +m[6] > 59 || !m[7]) return null;
    return dayKey(new Date(day + "T" + m[4] + ":" + m[5] + ":" + m[6] + "Z"));
  }
  const start = localDay("x-clipstart"),
    end = localDay("x-clipend");
  return start && end && start <= end ? [start, end] : null;
}
module.exports = { merge, clipCoverage };
