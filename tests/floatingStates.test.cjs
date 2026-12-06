const { test } = require("node:test");
const assert = require("node:assert/strict");
const { tabStates, floatingStateSync } = require("../src/floatingStates");

test("Issue #13: tab states reuse the navigator's flags and #10 marks", () => {
  assert.deepEqual(
    tabStates(
      { month: true, week: false, day: true },
      { month: "update", week: "update", day: "fetch" },
    ),
    { month: "on:update", week: "off", day: "on:fetch" },
  );
  assert.deepEqual(tabStates({ month: "error", week: null, day: true }, { day: null }), {
    month: "error",
    week: "unknown",
    day: "on",
  });
  // A mark without a created note is never shown.
  assert.equal(tabStates({ day: false }, { day: "update" }).day, "off");
});

test("Issue #13: state sync sends only changes, coalesces requests and follows the date", async () => {
  let day = "2026-12-05";
  let enabled = true;
  let evaluations = 0;
  let result = { month: "off", week: "off", day: "off" };
  let release;
  const pushed = [];
  const sync = floatingStateSync({
    today: () => day,
    enabled: async () => enabled,
    evaluate: async (date) => {
      evaluations++;
      if (release) await new Promise((resolve) => (release = resolve));
      return { ...result, date };
    },
    push: async (states) => pushed.push(states),
  });
  await sync.run();
  assert.equal(pushed.length, 1);
  await sync.run(); // unchanged: nothing sent
  assert.equal(pushed.length, 1);

  // Requests during an evaluation run it once more, not once per request.
  release = () => {};
  const first = sync.run();
  sync.run();
  sync.run();
  await Promise.resolve();
  const waiting = release;
  release = null;
  waiting();
  await first;
  assert.equal(evaluations, 4);

  // The minute tick evaluates only on a new date.
  await sync.tick();
  assert.equal(evaluations, 4);
  day = "2026-12-06";
  await sync.tick();
  assert.equal(evaluations, 5);
  assert.equal(pushed.at(-1).date, "2026-12-06");

  // null keeps the shown states (fetch running).
  result = null;
  const evaluateNull = floatingStateSync({
    today: () => day,
    enabled: async () => true,
    evaluate: async () => null,
    push: async (states) => pushed.push(states),
  });
  const count = pushed.length;
  await evaluateNull.run();
  assert.equal(pushed.length, count);

  // Disabled: no evaluation; enabling again sends the states again.
  enabled = false;
  result = { month: "on", week: "off", day: "off" };
  await sync.run();
  assert.equal(evaluations, 5);
  enabled = true;
  await sync.run();
  assert.equal(pushed.at(-1).month, "on");
});

test("Issue #13: a failed evaluation is retried on the next request", async () => {
  let fail = true;
  const pushed = [];
  const sync = floatingStateSync({
    today: () => "2026-12-05",
    enabled: async () => true,
    evaluate: async () => {
      if (fail) throw Error("inspect failed");
      return { month: "on", week: "on", day: "on" };
    },
    push: async (states) => pushed.push(states),
  });
  await sync.run();
  assert.equal(pushed.length, 0);
  fail = false;
  await sync.run();
  assert.equal(pushed.length, 1);
});
