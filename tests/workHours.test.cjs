const test = require("node:test");
const assert = require("node:assert/strict");
const { dailyShades, sheet } = require("../src/design");
const { weekPaper } = require("../src/weekPaper");
const { validWorkHours, workTimeLabel } = require("../src/workHours");

test("Daily shading includes time labels and stops at the memo divider", () => {
  const day = "2026-12-01";
  assert.deepEqual(dailyShades(day), [
    [0, 468, 632, 684],
    [0, 1332, 632, 1764],
  ]);
  assert.deepEqual(dailyShades(day, [8, 18], { workHours: [540, 1020] }), [
    [0, 468, 632, 598],
    [0, 1634, 632, 1764],
  ]);
  assert.ok(
    sheet(day, [], 1404, 1872, [8, 18]).some(
      ({ points }) =>
        points?.[0].y === 598 && points[1].y === 598 && points[1].x === 632,
    ),
  );
  const off = { shadeNonWorking: false };
  assert.deepEqual(dailyShades(day, [6, 24], off), []);
  for (const holiday of ["2026-12-05", "2027-01-01"])
    assert.deepEqual(dailyShades(holiday, [6, 24], off), [[0, 0, 632, 1872]]);
  assert.deepEqual(
    dailyShades("2027-01-01", [6, 24], { ...off, holidays: false }),
    [],
  );
});

test("Weekly shades half-hour rows, keeps the weekend memo white and honors holiday visibility", () => {
  const day = "2027-01-01";
  const shades = weekPaper(day, null).header.shades;
  assert.deepEqual(shades.slice(0, 2), [
    [75, 360, 327, 576],
    [75, 1224, 327, 1656],
  ]);
  assert.deepEqual(shades.at(-1), [1083, 216, 1335, 1656]);
  assert.deepEqual(weekPaper(day, null, true).header.shades, [
    [75, 216, 327, 1656],
    [327, 216, 579, 1656],
  ]);
  assert.equal(weekPaper(day, null, false, false).header.shades.length, 10);
});

test("work hours are clipped to the displayed axis and require ordered half-hours", () => {
  const day = "2026-12-01";
  for (const workHours of [
    [0, 480],
    [1080, 1440],
  ])
    assert.deepEqual(dailyShades(day, [8, 18], { workHours }), [
      [0, 468, 632, 1764],
    ]);
  assert.deepEqual(dailyShades(day, [8, 18], { workHours: [0, 1440] }), []);
  for (const invalid of [
    [510, 510],
    [1050, 510],
    [511, 1050],
    [-30, 120],
    [0, 1470],
  ])
    assert.equal(validWorkHours(invalid), false);
  assert.equal(validWorkHours([510, 1440]), true);
  assert.equal(workTimeLabel(510), "08:30");
  assert.equal(workTimeLabel(1440), "24:00");
});
