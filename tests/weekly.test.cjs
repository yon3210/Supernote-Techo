const test = require("node:test");
const assert = require("node:assert/strict");
const { weekPaper } = require("../src/weekPaper");

test("weekly layout uses 36px squares, five equal days and the prior ISO week year", () => {
  const paper = weekPaper("2027-01-01");
  assert.equal(paper.monday, "2026-12-28");
  assert.equal(paper.isoYear, 2026);
  assert.equal(paper.isoWeek, 53);
  assert.equal(paper.dates.at(-1).date, "2027-01-03");
  const columns = paper.lines.filter(([x, , right]) => x === right);
  const rows = paper.lines.filter(([, y, , bottom]) => y === bottom);
  assert.deepEqual(
    columns.map(([x]) => x),
    Array.from({ length: 36 }, (_, i) => 75 + i * 36),
  );
  assert.deepEqual(
    rows.map(([, y]) => y),
    Array.from({ length: 37 }, (_, i) => 360 + i * 36),
  );
  assert.equal(columns.filter(([, y]) => y < 360).length, 6);
});

test("weekend page shares the time scale and fills three columns with square memo grid", () => {
  const { monthOverflowDemo } = require("../src/monthOverflowDemo");
  const weekend = weekPaper("2026-12-17", monthOverflowDemo(true), true);
  assert.deepEqual(
    weekend.header.captions.slice(0, 3),
    weekPaper("2026-12-17").header.captions.slice(0, 3),
  );
  assert.deepEqual(weekend.header.shades, [
    [75, 216, 327, 1656],
    [327, 216, 579, 1656],
  ]);
  assert.equal(weekend.bands.length, 3);
  assert.ok(
    weekend.lines.some((line) => line.join(",") === "579,216,1335,216,170,1"),
  );
  assert.ok(
    weekend.lines.some((line) => line.join(",") === "75,1656,579,1656,170,1"),
  );
});

test("weekly boundary fixture preserves midnight end, page-crossing bands and overflow", () => {
  const { parseCalendar } = require("../src/calendar");
  const data = parseCalendar(
    require("node:fs").readFileSync(
      "fixtures/weekly-boundary-demo.ics",
      "utf8",
    ),
  );
  const weekday = weekPaper("2026-12-21", data);
  const weekend = weekPaper("2026-12-21", data, true);
  assert.deepEqual(
    weekday.bands.map(({ band }) => band.map((p) => p.y)),
    [
      [360, 432],
      [1620, 1656],
      [1512, 1656],
    ],
  );
  assert.deepEqual(
    weekend.bands.map(({ band }) => band.map((p) => p.y)),
    [[360, 504]],
  );
  for (const [page, titles] of [
    [
      weekday,
      ["終日 展示", "時間外 04:00〜05:00 朝市", "朝の作業", "夜の観察"],
    ],
    [weekend, ["続 夜間観測", "ほか2件 終1 外1"]],
  ]) {
    for (const title of titles)
      assert.ok(
        page.labels.some((l) => l.text === title),
        title,
      );
  }
});

test("weekly status key uses the Monday folder and ISO week year", () => {
  const { weekOf, weekNoteKey } = require("../src/monthly");
  assert.equal(weekNoteKey(weekOf("2026-01-01")), "2025-12:2026-W01");
  assert.equal(weekNoteKey(weekOf("2027-01-01")), "2026-12:2026-W53");
});

test("weekly holiday caption and shade follow the setting on weekdays only", () => {
  const weekday = weekPaper("2027-01-01", null, false, true, { shadeNonWorking: false });
  assert.ok(weekday.header.captions.some(([title]) => title === "元日"));
  assert.deepEqual(weekday.header.shades, [[1083, 216, 1335, 1656]]);
  assert.deepEqual(
    weekPaper("2027-01-01", null, false, false, { shadeNonWorking: false }).header.shades,
    [],
  );
  assert.equal(
    weekPaper("2027-01-01", null, true, false).header.shades.length,
    2,
  );
});
