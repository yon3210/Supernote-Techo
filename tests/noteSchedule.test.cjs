const { test } = require("node:test");
const assert = require("node:assert/strict");
const { scheduleInput } = require("../src/noteSchedule");

test("weekend input changes independently; acquisition timestamps do not enter drawing input", () => {
  const record = { day: "2026-12-19", kind: "week" };
  const event = {
    title: "架空",
    allDay: true,
    start: new Date(2026, 11, 19, 8).getTime(),
    end: new Date(2026, 11, 19, 9).getTime(),
  };
  const inputs = (rows) =>
    scheduleInput(record, (day) => (day === record.day ? rows : [])).pages;
  const original = inputs([event]);
  assert.deepEqual(inputs([{ ...event, lastSuccess: "later" }]), original);
  const after = inputs([{ ...event, calendarIcon: "B1" }]);
  assert.equal(after[0], original[0]);
  assert.notEqual(after[1], original[1]);
  assert.notEqual(inputs([])[1], original[1]);
});
