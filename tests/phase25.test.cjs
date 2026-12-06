const { test } = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { transformFileSync } = require("@babel/core");
const vm = require("node:vm");

test("cold start, merged note generation and return across an ISO week-year boundary", async () => {
  const date = "2021-01-01";
  const monthly = "2021-M01";
  const weekly = "2020-12:2020-W53";
  const sources = [
    {
      id: "local",
      number: 1,
      kind: "file",
      name: "架空ローカル",
      source: "fake.ics",
    },
    {
      id: "remote",
      number: 2,
      kind: "url",
      name: "架空購読",
      source: "https://example.invalid/demo.ics",
    },
  ];
  const ics = (title) =>
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Planner//Test//EN",
      "BEGIN:VEVENT",
      "UID:shared",
      "DTSTAMP:20201201T000000Z",
      "DTSTART:20210101T010000Z",
      "DTEND:20210101T020000Z",
      "SUMMARY:" + title,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
  let savedSettings = JSON.stringify({ calendars: sources });
  const existing = new Set();
  const writes = [];
  const reads = [];
  let foreground, launchFloating;
  const navigation = [];
  const device = {
    files: {
      load: async () => savedSettings,
      save: async (json) => { savedSettings = json; },
      readICS: async () => {
        reads.push("local");
        return ics("架空会議");
      },
      readSubscription: async () => {
        reads.push("remote");
        return ics("架空展示");
      },
    },
    permission: async () => {},
    requestInternet: async () => true,
    moveNoteRoot: async () => "techo",
    lastRootMove: () => null,
    observeHostReturn: (callback) => {
      foreground = callback;
      return { remove() {} };
    },
    updateSchedule: async () => "legacy",
    inspect: async (key) => ({ exists: existing.has(key), path: key }),
    create: async (day, events, _range, options) => {
      writes.push({ ...options, events });
      const key = options.monthKey ?? day;
      existing.add(key);
      return key;
    },
    open: async (path) => {
      navigation.push(["open", path]);
    },
    SAVE_FAILED: "ノートを保存できなかったため、切り替えを中止しました。もう一度押してください。",
  };
  const rn = Object.fromEntries(
    [
      "SafeAreaView",
      "ScrollView",
      "View",
      "Text",
      "TextInput",
      "Pressable",
    ].map((name) => [name, name]),
  );
  rn.StyleSheet = { create: (styles) => styles };
  rn.AppState = { addEventListener: () => ({ remove() {} }) };
  const exports = {};
  const { code } = transformFileSync("src/App.js");
  vm.runInNewContext(code, {
    exports,
    require(name) {
      if (name === "react-native") return rn;
      if (name === "./device") return device;
      if (name === "./Navigator") return { Navigator: () => null };
      if (name === "./floatingTab")
        return {
          floatingTab: { enabled: async () => false },
          observeTabLaunch: (callback) => {
            launchFloating = callback;
            return () => {};
          },
          closeTabLaunch: async () => {
            navigation.push(["close"]);
            return true;
          },
        };
      if (name === "./calendar")
        return { ...require("../src/calendar"), dayKey: () => date };
      return name.startsWith("./")
        ? require("../src/" + name.slice(2))
        : require(name);
    },
  });

  const previousAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let view;
  try {
    await act(async () => {
      view = create(React.createElement(exports.default));
    });
    const components = (name) =>
      view.root.findAll((node) => node.type?.name === name);
    const month = () => components("MonthView")[0];
    const press = (label) =>
      act(async () => {
        const button = components("Button").find(
          (node) => node.props.label === label,
        );
        assert.ok(button, label);
        await button.props.onPress();
      });

    assert.equal(month().props.day, date);
    assert.deepEqual(reads.sort(), ["local", "remote"]);
    assert.equal(month().props.data(date).length, 2);
    await press("作成");
    assert.equal(writes[0].monthKey, monthly);
    assert.match(
      writes[0].monthPaper.labels.map((row) => row.text).join(" "),
      /架空会議.*架空展示/,
    );
    assert.ok(components("Button").some((node) => node.props.label === "表示"));
    await act(async () => foreground());
    assert.equal(month().props.day, date);

    await act(async () =>
      month().props.onWeek(require("../src/monthly").weekOf(date)),
    );
    await press("作成");
    assert.equal(writes[1].monthKey, weekly);
    assert.equal(writes[1].pages.length, 2);
    assert.match(
      writes[1].pages[0].labels.map((row) => row.text).join(" "),
      /架空会議.*架空展示/,
    );
    await act(async () => foreground());
    assert.ok(components("Button").some((node) => node.props.label === "表示"));
    const { caption } = require("../src/calendar");
    await press(caption(date));
    await press("作成");
    assert.equal(writes[2].events.length, 2);
    await act(async () => foreground());
    assert.ok(components("Button").some((node) => node.props.label === "表示"));
    await press("月間");
    assert.equal(month().props.day, date);
    assert.equal(month().props.marked[date], true);
    assert.equal(month().props.marked[weekly], true);
    assert.equal(writes.length, 3);
    assert.equal(reads.length, 2);

    // Exercise the production navigator entry point and its floating-window handoff.
    await act(async () => {
      view.update(
        React.createElement(exports.default, {
          navigator: true,
          key: "production",
        }),
      );
    });
    const navigatorProps = () => components("Navigator")[0].props;
    await act(async () => launchFloating(true));
    assert.equal(navigatorProps().day, date);
    assert.equal(navigatorProps().flags.day, true);
    const writesBeforeOpening = writes.length;
    const action = navigation.length;
    await act(async () => navigatorProps().requestNote("day"));
    assert.deepEqual(navigation.slice(action), [["open", date], ["close"]]);
    assert.equal(writes.length, writesBeforeOpening);
    await act(async () => foreground());
    assert.equal(navigatorProps().day, date);

    const inspectNote = device.inspect;
    device.inspect = async () => { throw Error("temporary read error"); };
    const retryStart = navigation.length;
    await act(async () => navigatorProps().requestNote("day"));
    assert.equal(navigatorProps().flags.day, "error");
    assert.equal(navigation.length, retryStart);

    device.inspect = inspectNote;
    device.updateSchedule = async () => { throw Error("予定の描画に失敗しました"); };
    await act(async () => navigatorProps().requestNote("day"));
    assert.deepEqual(navigation.slice(retryStart), [["open", date]]);
    assert.equal(navigatorProps().flags.day, true);
    assert.equal(writes.length, writesBeforeOpening);

    // Issue #18: a direct tab tap stopped by a failed save shows only the reason in
    // the navigator: no note is opened and no calendar is fetched.
    const beforeUnsaved = navigation.length;
    const readsBeforeUnsaved = reads.length;
    await act(async () => launchFloating(false, { target: "nav", long: false, unsaved: true, fetch: false }));
    assert.equal(navigatorProps().notice, device.SAVE_FAILED);
    assert.equal(navigation.length, beforeUnsaved);
    assert.equal(reads.length, readsBeforeUnsaved);
    // A plain navigator launch clears it.
    await act(async () => launchFloating(false, { target: "nav", long: false, fetch: false }));
    assert.equal(navigatorProps().notice, "");

    assert.deepEqual(Array.from(navigatorProps().settingsValue.workHours), [540, 1080]);
    await act(async () => {
      assert.equal(await navigatorProps().saveSetting({ workHours: [630, 540] }), false);
      assert.equal(await navigatorProps().saveSetting({ workHours: [540, 1020], shadeNonWorking: false }), true);
    });
    assert.deepEqual(JSON.parse(savedSettings).workHours, [540, 1020]);
    await act(async () => view.unmount());
    await act(async () => { view = create(React.createElement(exports.default, { navigator: true })); });
    assert.deepEqual(Array.from(navigatorProps().settingsValue.workHours), [540, 1020]);
    assert.equal(navigatorProps().settingsValue.shadeNonWorking, false);
  } finally {
    if (view) await act(async () => view.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
