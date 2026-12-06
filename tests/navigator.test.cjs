const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  monthDays,
  jumpMonth,
  noteKeys,
  eventPreview,
  dayAppearance,
  sourceIcons,
} = require("../src/navigatorModel");

test("navigator always shows 42 cells and clamps the selection across years", () => {
  for (const date of ["2027-02-11", "2026-12-31", "2026-11-01"]) {
    const days = monthDays(date);
    assert.equal(days.length, 42);
    assert.equal(new Set(days).size, 42);
    assert.equal(new Date(days[0] + "T00:00:00Z").getUTCDay(), 1);
  }
  assert.equal(jumpMonth("2026-12-31", 2027, 2), "2027-02-28");
  assert.deepEqual(noteKeys("2027-01-02"), {
    day: "2027-01-02",
    month: "2027-M01",
    week: "2026-12:2026-W53",
  });
});

test("holiday visibility is independent of weekends and title limit", () => {
  assert.deepEqual(dayAppearance("2026-05-06", true), {
    holiday: "休日",
    shaded: true,
  });
  assert.deepEqual(dayAppearance("2026-05-06", false), {
    holiday: "",
    shaded: false,
  });
  assert.equal(dayAppearance("2026-05-09", false).shaded, true);
  assert.deepEqual(eventPreview([1, 2, 3, 4, 5, 6]), {
    events: [1, 2, 3],
    overflow: 3,
  });
  assert.deepEqual(
    Object.keys(sourceIcons).sort(),
    Object.keys(require("../src/source-icons.json")).sort(),
  );
});

test("calendar icons preserve acquisition and source identity", () => {
  const fixture = require("node:fs").readFileSync(
    "fixtures/calendar-integration-demo.ics",
    "utf8",
  );
  const {
    refreshCalendars,
    calendarEntries,
  } = require("../src/calendarSources");
  return refreshCalendars(
    [
      {
        id: "local",
        name: "架空",
        icon: "B1",
        kind: "file",
        source: "fixture",
      },
    ],
    {
      readFile: async () => fixture,
      now: () => "synthetic",
    },
  ).then((sources) => {
    assert.equal(sources[0].lastSuccess, "synthetic");
    assert.equal(calendarEntries(sources, "2012-06-30")[0].calendarIcon, "B1");
  });
});

test("high-density Japanese titles preserve four display rows and report the exact overflow", () => {
  const titles = Array.from({ length: 7 }, (_, n) => ({
    title: "架空の長い予定件名を読みやすく省略するための確認 " + (n + 1),
    calendarIcon: n % 2 ? "P2" : "B1",
  }));
  assert.deepEqual(eventPreview(titles.slice(0, 4)), {
    events: titles.slice(0, 4),
    overflow: 0,
  });
  assert.deepEqual(eventPreview(titles), {
    events: titles.slice(0, 3),
    overflow: 4,
  });
  assert.equal(dayAppearance("2027-01-11", true).holiday, "成人の日");
});
