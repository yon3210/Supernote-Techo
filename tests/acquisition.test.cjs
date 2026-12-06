const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { acquire, emptyLabel } = require("../src/acquisition");
const blank = "BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR";
test("failed first read keeps registered path for retry without a success time", async () => {
  let saved = { source: null, data: null, lastSuccess: null };
  await assert.rejects(
    acquire(saved, "fake.ics", "例", {
      read: async () => {
        throw Error();
      },
      save: async (v) => (saved = v),
    }),
  );
  assert.equal(saved.source, "fake.ics");
  assert.equal(saved.lastSuccess, null);
  assert.equal(emptyLabel(saved, "2026-12-01"), "未取得");
});
test("parse failure preserves previous successful calendar and metadata", async () => {
  const old = {
    source: "one.ics",
    lastSuccess: "previous",
    data: ["vcalendar", [], []],
  };
  let saved = old;
  await assert.rejects(
    acquire(old, "two.ics", "例", {
      read: async () => "bad",
      save: (v) => (saved = v),
    }),
  );
  assert.equal(saved, old);
});
test("successful zero count commits and distinguishes unknown and known coverage", async () => {
  let saved = { source: "one.ics" };
  await acquire(saved, "one.ics", "例", {
    read: async () => blank,
    save: (v) => (saved = v),
    now: () => "now",
  });
  assert.equal(saved.lastSuccess, "now");
  assert.match(emptyLabel(saved, "2026-12-01"), /期間不明/);
  saved.coverage = ["2026-12-01", "2026-12-31"];
  assert.match(emptyLabel(saved, "2026-11-30"), /期間外/);
  assert.equal(emptyLabel(saved, "2026-12-01"), "取得データ内に予定なし");
});
