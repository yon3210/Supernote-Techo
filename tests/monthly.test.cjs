const test = require("node:test");
const assert = require("node:assert/strict");
const { monthWeeks } = require("../src/monthly");

test("January opens on the December Monday of ISO week 53", () => {
  const [week] = monthWeeks("2027-01-18");
  assert.equal(week.monday, "2026-12-28");
  assert.equal(week.isoYear, 2026);
  assert.equal(week.isoWeek, 53);
  assert.equal(week.days[6], "2027-01-03");
});

test("draw exactly the rows required for four-, five- and six-week months", () => {
  for (const [day, rows, last] of [
    ["2027-02-15", 4, "2027-02-28"],
    ["2026-12-18", 5, "2027-01-03"],
    ["2026-08-01", 6, "2026-09-06"],
  ]) {
    const weeks = monthWeeks(day);
    assert.equal(weeks.length, rows);
    assert.equal(weeks.at(-1).days[6], last);
    assert.equal(new Set(weeks.flatMap((w) => w.days)).size, rows * 7);
  }
});

test("month navigation clamps the selected day at month end", () => {
  const { shiftMonth } = require("../src/monthly");
  assert.equal(shiftMonth("2027-01-31", 1), "2027-02-28");
  assert.equal(shiftMonth("2028-03-31", -1), "2028-02-29");
});

test("month paper keeps identical cells and square memo pitch across four to six weeks", () => {
  const { monthPaper } = require("../src/monthPaper");
  for (const [day, weeks] of [
    ["2027-02-01", 4],
    ["2026-12-01", 5],
    ["2026-11-01", 6],
  ]) {
    const { lines } = monthPaper(day, null);
    assert.ok(lines.every((l) => l[4] === 170));
    const calendar = lines.filter((l) => l[1] <= 303 + 237 * weeks);
    assert.deepEqual(
      calendar.filter((l) => l[0] === l[2]).map((l) => l[0]),
      Array.from({ length: 8 }, (_, i) => 36 + Math.round((1332 * i) / 7)),
    );
    assert.deepEqual(
      calendar.filter((l) => l[1] === l[3]).map((l) => l[1]),
      Array.from({ length: weeks + 1 }, (_, i) => 303 + 237 * i),
    );
    const memo = lines.filter((l) => l[1] > 303 + 237 * weeks);
    assert.ok(
      memo.every(
        (l) => (l[0] - 36) % 36 === 0 && (l[1] - 328 - weeks * 237) % 36 === 0,
      ),
    );
    assert.equal(
      memo.filter((l) => l[1] === l[3]).length,
      { 4: 13, 5: 6, 6: 0 }[weeks],
    );
    if (weeks < 6) assert.ok(memo.some((l) => l[0] === 1368 && l[2] === 1368));
    assert.equal(calendar.length + memo.length, lines.length);
  }
});

test("adjacent demo days distinguish last available row from overflow", () => {
  const { monthOverflowDemo } = require("../src/monthOverflowDemo");
  const paper = require("../src/monthPaper").monthPaper(
    "2026-12-01",
    monthOverflowDemo(),
  );
  const at = (column) =>
    paper.labels.filter(
      (item) => item.box.left === 41 + Math.round((1332 * column) / 7),
    );
  assert.equal(at(1).length, 1);
  assert.ok(at(1)[0].text.length > 15);
  assert.equal(at(2).length, 4);
  assert.equal(at(2)[3].text, "模型展示");
  assert.equal(at(3).length, 4);
  assert.equal(at(3)[3].text, "ほか2件");
});

test("monthly holiday switch preserves weekend shades and all event rows end before almanac", () => {
  const { monthPaper } = require("../src/monthPaper");
  const options = (date) =>
    date === "2027-02-23"
      ? Array.from({ length: 7 }, (_, i) => ({
          title: "架空の予定 " + i,
          calendarIcon: "B1",
        }))
      : [];
  const on = monthPaper("2027-02-23", options, true);
  const off = monthPaper("2027-02-23", options, false);
  const holiday = on.header.captions.find(([text]) => text === "天皇誕生日");
  assert.equal(holiday[1], 36 + Math.round(1332 / 7) + 62);
  assert.equal(holiday[6], false);
  assert.equal(holiday[3], 17);
  assert.equal(on.titleInset, 24);
  assert.ok(!off.header.captions.some(([text]) => text === "天皇誕生日"));
  assert.equal(on.header.shades.length, off.header.shades.length + 2);
  assert.deepEqual(on.labels, off.labels);
  assert.equal(on.labels.at(-1).text, "ほか4件");
  assert.equal(on.labels.at(-1).icon, undefined);
  assert.ok(
    on.labels
      .slice(0, -1)
      .every(
        ({ box, icon }) => icon === "B1" && box.bottom <= 303 + 4 * 237 - 29,
      ),
  );
});

test("monthly event boxes reclaim horizontal padding without shrinking the text", () => {
  const { monthPaper } = require("../src/monthPaper");
  const sheet = monthPaper("2027-09-20", (date) =>
    date === "2027-09-20"
      ? [{ title: "画面とノートの架空予定件名を比較する" }]
      : [],
  );
  assert.equal(sheet.labels[0].box.left, 41);
  assert.equal(sheet.labels[0].box.right, 222);
  assert.equal(sheet.labels[0].font, 24);
  assert.equal(sheet.titleInset, 24);
});
