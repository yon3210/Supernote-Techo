const test = require("node:test");
const assert = require("node:assert/strict");
const { acquire } = require("../src/acquisition");
const { entriesForDay } = require("../src/calendar");
process.env.TZ = "Asia/Tokyo";
const day = "2026-12-01";
const event = (uid, revision, title, extra = []) =>
  [
    "BEGIN:VEVENT",
    "UID:" + uid,
    "SEQUENCE:" + revision,
    "DTSTART:20261201T100000",
    "SUMMARY:" + title,
    ...extra,
    "END:VEVENT",
  ].join("\n");
function calendar(...lines) {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join(
    "\n",
  );
}
function importer() {
  let record = { source: null };
  return {
    get record() {
      return record;
    },
    titles() {
      return entriesForDay(record.data, day)
        .map((x) => x.title)
        .sort();
    },
    async read(text, source = "demo.ics") {
      await acquire(record, source, "架空", {
        read: async () => text,
        now: () => "now",
        save: async (next) => {
          record = next;
        },
      });
    },
  };
}
test("partial snapshots, stale updates, cancellation and replay retain source history", async () => {
  const host = importer(),
    old = calendar(event("a", 1, "旧"), event("b", 1, "保持"));
  await host.read(old);
  await host.read(calendar(event("a", 2, "新")));
  await host.read(old);
  assert.deepEqual(host.titles(), ["保持", "新"]);
  await host.read(
    calendar(
      "METHOD:CANCEL",
      "BEGIN:VEVENT",
      "UID:a",
      "SEQUENCE:3",
      "END:VEVENT",
    ),
  );
  await host.read(old);
  assert.deepEqual(host.titles(), ["保持"]);
  await host.read(calendar(event("a", 1, "別")), "other.ics");
  assert.deepEqual(host.titles(), ["別"]);
  await host.read(calendar());
  assert.deepEqual(host.titles(), ["保持"]);
});
test("clip hints, ambiguous equal revisions and unreadable free/busy exports", async () => {
  const host = importer();
  await host.read(
    calendar(
      "X-CLIPSTART:20261130T150000Z",
      "X-CLIPEND:20261231T145959Z",
      event("x", 0, "元"),
    ),
  );
  assert.deepEqual(host.record.coverage, ["2026-12-01", "2026-12-31"]);
  await host.read(calendar(event("x", 0, "競合")));
  assert.deepEqual(host.titles(), ["元"]);
  assert.equal(host.record.coverage, null);
  const before = host.record;
  await assert.rejects(host.read(calendar("BEGIN:VFREEBUSY", "END:VFREEBUSY")));
  assert.equal(host.record, before);
});
test("a moved recurrence and cancellation survive re-import of the series", async () => {
  const host = importer(),
    series = calendar(event("r", 1, "系列", ["RRULE:FREQ=DAILY;COUNT=3"]));
  await host.read(series);
  await host.read(
    calendar(
      "BEGIN:VEVENT",
      "UID:r",
      "SEQUENCE:2",
      "RECURRENCE-ID:20261201T100000",
      "DTSTART:20261202T110000",
      "SUMMARY:変更回",
      "END:VEVENT",
    ),
  );
  assert.deepEqual(host.titles(), []);
  await host.read(calendar(event("r", 3, "取消", ["STATUS:CANCELLED"])));
  await host.read(series);
  assert.deepEqual(entriesForDay(host.record.data, "2026-12-02"), []);
});
