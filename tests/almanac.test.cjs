const test = require("node:test"),
  assert = require("node:assert/strict");
const { header, sheet } = require("../src/design");
test("civil date, leap month, season and age at JST noon", () => {
  assert.equal(header("2025-07-25").calendar.lunar, "旧閏6月1日");
  assert.equal(header("2026-12-01").calendar.age, "21.8");
  assert.equal(header("2026-12-01").calendar.season, "小雪・朔風払葉");
  assert.equal(header("2026-12-22").calendar.season.split("・")[0], "冬至");
  assert.equal(header("2024-12-31").calendar, null);
});
test("year boundary and variable digit counts keep fixed grid and axis", () => {
  const dates = ["2026-01-01", "2026-12-31", "2027-01-01", "2028-02-29"];
  const pattern = (d) => sheet(d, [], 1404, 1872).filter((e) => e.points && e.points[0].x !== 92);
  for (const d of dates) {
    assert.ok(header(d).calendar.age);
    assert.deepEqual(pattern(d), pattern(dates[0]));
    assert.ok(
      pattern(d).every((e) =>
        e.points.every((p) => p.y <= 1872),
      ),
    );
  }
});

test("all 24 term start dates in NAOJ's 2026 calendar", () => {
  const days="01-05 01-20 02-04 02-19 03-05 03-20 04-05 04-20 05-05 05-21 06-06 06-21 07-07 07-23 08-07 08-23 09-07 09-23 10-08 10-23 11-07 11-22 12-07 12-22".split(" ");
  const terms="小寒 大寒 立春 雨水 啓蟄 春分 清明 穀雨 立夏 小満 芒種 夏至 小暑 大暑 立秋 処暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至".split(" ");
  for(let i=0;i<days.length;i++){
    const key="2026-"+days[i];
    const prev=new Date(Date.parse(key+"T00:00:00Z")-86400000).toISOString().slice(0,10);
    assert.equal(header(key).calendar.season.split("・")[0],terms[i]);
    assert.notEqual(header(prev).calendar.season.split("・")[0],terms[i]);
  }
});


test("solar icons use Tokyo time and a shared axis with distinct fill", () => {
  const { solarIcons } = require("../src/design");
  const icons = solarIcons("2026-12-04", [5, 24]);
  assert.deepEqual(icons.map(([x, , fill]) => [x, fill]), [[611, false], [611, true]]);
  assert.ok(icons[0][1] < icons[1][1]);
  assert.deepEqual(solarIcons("2026-12-04", [10, 15]), []);
  assert.deepEqual(solarIcons("2026-12-04", [6, 24]).map((icon) => icon[2]), [false, true]);
});

test("Daily memo grid keeps page margins and can be omitted independently", () => {
  const day = "2028-02-29";
  assert.equal(header(day).englishMonth, "February");
  assert.equal(header(day).dayProgress, "60/366");
  assert.equal(header(day).daysRemaining, "残り306日");
  const fullHeight = (info) => sheet(day, [], 1404, 1872, [6, 24], info)
    .filter(({ points }) => points?.[0].y === 144 && points[1].y === 1764);
  assert.equal(fullHeight({}).length, 20);
  assert.equal(fullHeight({ showGrid: false }).length, 0);
  assert.ok(sheet(day, [], 1404, 1872).some(({ points }) =>
    points?.[0].x === 632 && points[1].x === 1316 && points[0].y === 144));

});

test("Issue #11: the Daily memo area has no checkboxes; grid and rules stay", () => {
  const lines = (info) => sheet("2026-12-28", [], 1404, 1872, [6, 24], info).filter(({ points }) => points);
  const memo = 632;
  // The checkboxes were 2px ink squares inside the memo grid.
  for (const info of [{}, { showGrid: false }])
    assert.ok(!lines(info).some(({ points, weight }) => weight === 2 && points[0].x > memo));
  // Grid (86 = 20 columns + 46 rows + the memo rule + hour rules) is unchanged.
  assert.equal(lines({}).length, 86);
  assert.equal(lines({ showGrid: false }).filter(({ points }) => points[0].x >= memo).length, 1);
});
