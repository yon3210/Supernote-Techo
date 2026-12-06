process.env.TZ = "Asia/Tokyo";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const {
  parseCalendar,
  entriesForDay,
  timeLabel,
  dateAt,
  shift,
} = require("../src/calendar");
const { sheet, paper } = require("../src/design");
const fixture = readFileSync("fixtures/phase1-demo.ics", "utf8");
const sample = parseCalendar(fixture);
const key = "2026-12-01";
test("Outlook TZID, IANA, UTC, floating, all-day and overlapping events", () => {
  const rows = entriesForDay(sample, key, "demo");
  assert.deepEqual(
    rows.map((r) => timeLabel(r, key)),
    ["終日", "05:00〜05:30", "10:00〜11:00", "10:30〜11:00", "23:00〜24:00"],
  );
  assert.ok(rows.every((r) => r.calendarId === "demo"));
});
test("exclusive all-day end, midnight clipping, RRULE and EXDATE", () => {
  const next = entriesForDay(sample, shift(key, 1));
  assert.deepEqual(
    next.map((r) => timeLabel(r, shift(key, 1))),
    ["前日〜01:00"],
  );
  assert.equal(entriesForDay(sample, "2026-12-03").length, 1);
  assert.equal(entriesForDay(sample, "2026-12-04").length, 0);
});
test("empty calendar is valid; malformed input and invalid dates fail", () => {
  assert.equal(
    entriesForDay(
      parseCalendar("BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR"),
      key,
    ).length,
    0,
  );
  assert.throws(() => parseCalendar("broken"));
  assert.throws(() =>
    parseCalendar(fixture.replace("DTSTART:20261201T230000", "BAD:123")),
  );
  assert.throws(() => dateAt("2026-02-29"));
  assert.equal(shift("2028-02-29", 1), "2028-03-01");
});
test("moved occurrence and cancelled occurrence replace original slots", () => {
  const prefix = "BEGIN:VCALENDAR\nVERSION:2.0\n";
  const components = [
    [
      "DTSTART:20261201T100000",
      "DTEND:20261201T110000",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:original",
    ],
    [
      "RECURRENCE-ID:20261202T100000",
      "DTSTART:20261204T090000",
      "DTEND:20261204T100000",
      "SUMMARY:moved",
    ],
    ["RECURRENCE-ID:20261203T100000", "STATUS:CANCELLED"],
  ].map((lines) =>
    ["BEGIN:VEVENT", "UID:fake@example.invalid", ...lines, "END:VEVENT"].join(
      "\n",
    ),
  );
  const data = parseCalendar(
    prefix + components.join("\n") + "\nEND:VCALENDAR",
  );
  assert.equal(entriesForDay(data, "2026-12-02").length, 0);
  assert.equal(entriesForDay(data, "2026-12-03").length, 0);
  assert.equal(entriesForDay(data, "2026-12-04")[0].title, "moved");
});
test("layout reserves toolbar and memo area at two page sizes, includes off-axis notice", () => {
  for (const [w, h] of [
    [1404, 1872],
    [1000, 1400],
  ]) {
    const labels = sheet(key, entriesForDay(sample, key), w, h);
    assert.ok(labels.some((l) => l.text?.startsWith("時間外")));
    assert.ok(labels.some((l) => l.text?.startsWith("終日")));
    for (const { box } of labels.filter(l=>l.box)) {
      assert.ok(box.top >= Math.floor(h * paper.top) && box.bottom <= h);
      assert.ok(box.left >= 0 && box.right <= w && box.bottom > box.top);
    }
  }
});
