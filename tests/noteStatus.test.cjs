const { test } = require("node:test");
const assert = require("node:assert/strict");
const { noteStatus } = require("../src/noteStatus");
const { noteKeys } = require("../src/navigatorModel");

test("日付移動は未照会の日だけを読み、同じ月とISO週を再照会しない", async () => {
  const checks = [];
  let changes = 0;
  const status = noteStatus(
    async (key) => {
      checks.push(key);
      return { exists: key !== "2027-01-02" };
    },
    () => changes++,
  );
  async function select(day) {
    await Promise.all(
      Object.values(noteKeys(day)).map((key) => status.check(key)),
    );
  }
  await Promise.all([select("2027-01-01"), select("2027-01-02")]);
  await select("2027-01-01");
  assert.deepEqual(checks, [
    "2027-M01",
    "2026-12:2026-W53",
    "2027-01-01",
    "2027-01-02",
  ]);
  assert.equal(changes, 4);
  await status.check("2026-12:2026-W53", true);
  assert.equal(changes, 4);
});

test("未作成と照会失敗を区別し、再試行と古い応答を取り扱う", async () => {
  const deferred = [];
  const status = noteStatus(
    () => new Promise((resolve, reject) => deferred.push({ resolve, reject })),
    () => {},
  );
  const old = status.check("2027-01-01");
  const newer = status.check("2027-01-01", true);
  assert.equal(status.value("2027-01-01"), null);
  await Promise.resolve();
  deferred[1].reject(Error("private path"));
  await newer;
  deferred[0].resolve({ exists: false });
  await old;
  assert.equal(status.value("2027-01-01"), "error");
  const retry = status.check("2027-01-01", true);
  await Promise.resolve();
  deferred[2].resolve({ exists: false });
  await retry;
  assert.equal(status.value("2027-01-01"), false);
  status.record("2027-01-01", true);
  assert.equal(status.value("2027-01-01"), true);
});
