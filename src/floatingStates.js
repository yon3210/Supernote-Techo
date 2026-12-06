// Issue #13: the states of the floating tab's 30 / 7 / 1 buttons, taken from the same
// existence flags and update marks the navigator shows (#10): "on" (created),
// "off" (not created), "error" (check failed), "unknown"; a created note may add
// ":update" (black dot) or ":fetch" (gray dot).
function tabStates(flags, marks = {}) {
  const states = {};
  for (const kind of ["month", "week", "day"]) {
    const flag = flags[kind];
    const base =
      flag === true ? "on" : flag === false ? "off" : flag === "error" ? "error" : "unknown";
    const mark = marks[kind];
    states[kind] =
      base === "on" && (mark === "update" || mark === "fetch") ? base + ":" + mark : base;
  }
  return states;
}

// Recomputes the states when asked (fetch, creation, manual update, the tab hidden)
// and when the date changes. Runs one evaluation at a time and repeats once if asked
// again meanwhile. evaluate() may answer null to keep the shown states (while a fetch
// runs). Sends only changed states.
function floatingStateSync({ today, enabled, evaluate, push }) {
  let running = null;
  let again = false;
  let sent = null;
  let checkedDay = null;
  async function once() {
    if (!(await enabled())) {
      sent = null;
      return;
    }
    const day = today();
    checkedDay = day;
    const states = await evaluate(day);
    if (!states) return;
    const text = JSON.stringify(states);
    if (text === sent) return;
    sent = text;
    await push(states);
  }
  function run() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          try {
            await once();
          } catch {
            sent = null; // try again on the next request
          }
        } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  }
  return {
    run,
    // Called every minute: only a new date starts an evaluation.
    tick: () => (checkedDay !== null && today() !== checkedDay ? run() : running ?? Promise.resolve()),
  };
}

module.exports = { tabStates, floatingStateSync };
