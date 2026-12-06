const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { transformFileSync } = require("@babel/core");

test("floating tab follows host visibility and rejects overlapping opens", async () => {
  const exports = {};
  const { code } = transformFileSync("src/floatingTab.js", {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs"],
  });
  const visibility = [];
  let lifecycle;
  let tap;
  let finishOpen;
  let requests = 0;
  let disposed = 0;
  const native = {
    setViewVisible: (value) => visibility.push(value),
    dispose: () => {
      disposed++;
    },
  };
  const manager = {
    registerPluginLifeListener: ({ onMsg }) => {
      lifecycle = onMsg;
    },
    closePluginView: async () => true,
    showPluginView: () => {
      requests++;
      return new Promise((resolve) => {
        finishOpen = resolve;
      });
    },
  };
  vm.runInNewContext(code, {
    exports,
    require: (name) =>
      name === "react-native"
        ? {
            DeviceEventEmitter: {
              addListener: (_, callback) => {
                tap = callback;
              },
            },
            NativeModules: { NomadPlannerFloatingTab: native },
          }
        : { PluginManager: manager },
  });
  exports.initializeFloatingTab();
  lifecycle({ state: 2 });
  await tap();
  assert.equal(requests, 0);
  lifecycle({ state: 3 });
  const opening = tap();
  await tap();
  assert.equal(requests, 1);
  const launches = [];
  const unsubscribe = exports.observeTabLaunch((cold) => launches.push(cold));
  finishOpen(true);
  await opening;
  await exports.closeTabLaunch();
  const reopening = tap();
  finishOpen(true);
  await reopening;
  assert.deepEqual(launches, [true, false]);
  lifecycle({ state: 5 });
  assert.equal(disposed, 1);
  assert.deepEqual(visibility, [false, true, false, true, false, true]);
  unsubscribe();
});

test("Issue #13: 30 / 7 / 1 presses reach the navigator with their target", async () => {
  const exports = {};
  const { code } = transformFileSync("src/floatingTab.js", {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs"],
  });
  let lifecycle;
  let tap;
  let hidden = 0;
  vm.runInNewContext(code, {
    exports,
    require: (name) =>
      name === "react-native"
        ? {
            DeviceEventEmitter: { addListener: (_, callback) => (tap = callback) },
            NativeModules: {
              NomadPlannerFloatingTab: { setViewVisible() {}, dispose() {} },
            },
          }
        : {
            PluginManager: {
              registerPluginLifeListener: ({ onMsg }) => (lifecycle = onMsg),
              closePluginView: async () => true,
              showPluginView: async () => true,
            },
          },
  });
  exports.initializeFloatingTab();
  exports.observeTabHidden(() => hidden++);
  // Before the navigator is mounted, the request waits for it (cold start).
  await tap({ target: "week", long: true });
  const launches = [];
  exports.observeTabLaunch((cold, request) => launches.push([cold, request]));
  await exports.closeTabLaunch();
  await tap({ target: "day", long: false });
  lifecycle({ state: 3 });
  await tap({ target: "bogus", long: true }); // unknown target: the navigator, no long press
  lifecycle({ state: 4 });
  await tap();
  // The objects come from the vm context: compare their JSON.
  assert.deepEqual(JSON.parse(JSON.stringify(launches)), [
    [true, { target: "week", long: true }],
    [false, { target: "day", long: false }],
    [false, { target: "nav", long: false }],
    [false, { target: "nav", long: false }],
  ]);
  assert.equal(hidden, 3);
  assert.equal(exports.pluginViewShown(), true);
});

function loadTab(context = {}) {
  const exports = {};
  const { code } = transformFileSync("src/floatingTab.js", {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs"],
  });
  const state = { shown: 0 };
  vm.runInNewContext(code, {
    exports,
    setTimeout,
    clearTimeout,
    ...context,
    require: (name) =>
      name === "react-native"
        ? {
            DeviceEventEmitter: { addListener: (_, callback) => (state.tap = callback) },
            NativeModules: {
              NomadPlannerFloatingTab: { setViewVisible() {}, dispose() {} },
            },
          }
        : {
            PluginManager: {
              registerPluginLifeListener: ({ onMsg }) => (state.lifecycle = onMsg),
              closePluginView: async () => true,
              showPluginView: async () => (++state.shown, true),
            },
          },
  });
  exports.initializeFloatingTab();
  const launches = [];
  exports.observeTabLaunch((_, request) =>
    launches.push(request.target + (request.long ? "!" : "") + (request.fetch === false ? "-" : "")),
  );
  return { exports, state, launches };
}

test("Issue #15: a created note opens without the navigator; others keep their path", async () => {
  const { exports, state, launches } = loadTab();
  const asked = [];
  const opened = [];
  exports.setTabDirect(async (target, begin) => {
    asked.push(target);
    if (target === "day") return "same";
    if (target === "month") throw Error("check failed");
    if (target === "week") {
      if (!begin()) return "expired";
      opened.push(target);
      return "opened";
    }
  });
  await state.tap({ target: "day" }); // already shown: nothing happens
  await state.tap({ target: "week" }); // created: opened directly
  await state.tap({ target: "day", long: true }); // long press still asks to update
  state.lifecycle({ state: 3 });
  await state.tap({ target: "month" }); // failing check: navigator, without a fetch
  state.lifecycle({ state: 3 });
  await state.tap({ target: "nav" });
  assert.deepEqual(launches, ["day!", "month-", "nav"]);
  assert.deepEqual(asked, ["day", "week", "month"]);
  assert.deepEqual(opened, ["week"]);
  assert.equal(state.shown, 3);
});

test("Issue #15: missing, refused and pending answers", async () => {
  const { exports, state, launches } = loadTab();
  const answers = { day: "missing", week: "refused", month: "pending" };
  exports.setTabDirect(async (target) => answers[target]);
  await state.tap({ target: "day" }); // not created: create dialog, data fetch kept
  state.lifecycle({ state: 3 });
  await state.tap({ target: "week" }); // host refused (#8): navigator, no fetch
  state.lifecycle({ state: 3 });
  await state.tap({ target: "month" }); // openFile still pending: never a second change
  assert.deepEqual(launches, ["day", "week-"]);
  assert.equal(state.shown, 2);
});

test("Issue #18: an unsaved note stops the direct open; the navigator only tells the user", async () => {
  const { exports, state } = loadTab();
  const requests = [];
  exports.observeTabLaunch((_, request) => requests.push({ ...request }));
  exports.setTabDirect(async (target, begin) => (begin() ? "unsaved" : "expired"));
  for (const target of ["day", "week", "month"]) {
    state.lifecycle({ state: 3 });
    await state.tap({ target });
  }
  // A plain navigator: no shortcut that would open the note again, and no fetch.
  assert.deepEqual(requests, Array(3).fill({ target: "nav", long: false, unsaved: true, fetch: false }));
  assert.equal(state.shown, 3);
});

test("Issue #15 D: a tap whose replies never come does not block later taps", async () => {
  let clock = 1000;
  const timers = [];
  const { exports, state, launches } = loadTab({
    Date: { now: () => clock },
    // Paused JS timers (non-note screen): nothing fires until released.
    setTimeout: (fn) => timers.push(fn),
    clearTimeout() {},
  });
  let reply;
  const asked = [];
  exports.setTabDirect((target, begin) => {
    asked.push(target);
    if (asked.length === 1) return new Promise((resolve) => (reply = () => resolve(begin() ? "opened" : "expired")));
    return Promise.resolve(begin() ? "opened" : "expired");
  });
  const stuck = state.tap({ target: "week" });
  await new Promise((r) => setImmediate(r));
  clock += 1000;
  await state.tap({ target: "day" }); // still recent: ignored
  assert.deepEqual(asked, ["week"]);
  clock += 6000; // back on the note screen later: the stuck tap has expired
  await state.tap({ target: "day" });
  assert.deepEqual(asked, ["week", "day"]);
  // The old timer and reply arrive late: no navigator, and the note is not opened.
  timers[0]();
  reply();
  await stuck;
  assert.deepEqual(launches, []);
  assert.equal(state.shown, 0);
  // A lifecycle change also gives a pending tap up.
  const second = state.tap({ target: "month" });
  state.lifecycle({ state: 4 });
  await second;
  await state.tap({ target: "month" });
  assert.deepEqual(asked, ["week", "day", "month", "month"]);
});

test("Issue #13 review (legacy shape): unchanged taps without a direct handler", async () => {
  const exports = {};
  const { code } = transformFileSync("src/floatingTab.js", {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs"],
  });
  let lifecycle;
  let tap;
  let shown = 0;
  vm.runInNewContext(code, {
    exports,
    setTimeout,
    clearTimeout,
    require: (name) =>
      name === "react-native"
        ? {
            DeviceEventEmitter: { addListener: (_, callback) => (tap = callback) },
            NativeModules: {
              NomadPlannerFloatingTab: { setViewVisible() {}, dispose() {} },
            },
          }
        : {
            PluginManager: {
              registerPluginLifeListener: ({ onMsg }) => (lifecycle = onMsg),
              closePluginView: async () => true,
              showPluginView: async () => (++shown, true),
            },
          },
  });
  exports.initializeFloatingTab();
  const launches = [];
  exports.observeTabLaunch((_, request) => launches.push(request.target + (request.long ? "!" : "")));
  // Without a direct handler every tap reaches the navigator (with the fetch).
  await tap({ target: "day" });
  lifecycle({ state: 3 });
  await tap({ target: "week", long: true });
  assert.deepEqual(launches, ["day", "week!"]);
  assert.equal(shown, 2);
});
test("Issue #17: a tab launch is remembered while the view steps aside; taps then bring it back", async () => {
  const exports = {};
  const { code } = transformFileSync("src/floatingTab.js", {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs"],
  });
  let lifecycle;
  let tap;
  let shows = 0;
  vm.runInNewContext(code, {
    exports,
    require: (name) =>
      name === "react-native"
        ? {
            DeviceEventEmitter: { addListener: (_, callback) => (tap = callback) },
            NativeModules: {
              NomadPlannerFloatingTab: { setViewVisible() {}, dispose() {} },
            },
          }
        : {
            PluginManager: {
              registerPluginLifeListener: ({ onMsg }) => (lifecycle = onMsg),
              closePluginView: async () => true,
              showPluginView: async () => {
                shows++;
                return true;
              },
            },
          },
  });
  exports.initializeFloatingTab();
  const launches = [];
  exports.observeTabLaunch((cold, request) => launches.push(request.target));
  // Shown by the note app's plugin menu: not a tab launch.
  lifecycle({ state: 2 });
  assert.equal(exports.shownFromTab(), false);
  lifecycle({ state: 3 });
  await tap();
  assert.equal(exports.shownFromTab(), true);
  // The file picker: the view steps aside, the tab launch is kept.
  let returned = 0;
  const release = exports.holdTabTaps(() => returned++);
  await exports.closeTabLaunch();
  lifecycle({ state: 3 });
  await tap({ target: "day" });
  assert.equal(returned, 1, "the tap brings the dialog back");
  assert.deepEqual(launches, ["nav"], "and launches nothing");
  assert.equal(shows, 1);
  release();
  lifecycle({ state: 2 });
  assert.equal(exports.shownFromTab(), true);
  // Closed for real (閉じる or the host): the flag goes.
  await exports.closeTabLaunch();
  lifecycle({ state: 2 });
  assert.equal(exports.shownFromTab(), false);
});
test("Issue #17: showing the view again after the picker hides the tab over it", async () => {
  const exports = {};
  const { code } = transformFileSync("src/floatingTab.js", {
    configFile: false,
    babelrc: false,
    plugins: ["@babel/plugin-transform-modules-commonjs"],
  });
  const visibility = [];
  vm.runInNewContext(code, {
    exports,
    require: (name) =>
      name === "react-native"
        ? {
            DeviceEventEmitter: { addListener() {} },
            NativeModules: {
              NomadPlannerFloatingTab: {
                setViewVisible: (value) => visibility.push(value),
                dispose() {},
              },
            },
          }
        : {
            PluginManager: {
              registerPluginLifeListener() {},
              closePluginView: async () => true,
              showPluginView: async () => true,
            },
          },
  });
  exports.initializeFloatingTab();
  await exports.closeTabLaunch();
  assert.equal(exports.pluginViewShown(), false);
  // No lifecycle message follows the host's own re-show.
  assert.equal(await exports.showTabLaunch(), true);
  assert.equal(exports.pluginViewShown(), true);
  assert.deepEqual(visibility, [false, false, true]);
});