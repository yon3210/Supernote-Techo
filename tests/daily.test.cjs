process.env.TZ = "Asia/Tokyo";
global.IS_REACT_ACT_ENVIRONMENT = true;
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const React = require("react"),
  renderer = require("react-test-renderer"),
  { act } = React;
const { transformFileSync } = require("@babel/core"),
  vm = require("node:vm"),
  fs = require("node:fs");
const calendar = require("../src/calendar");
const fixture = fs.readFileSync("fixtures/phase1-demo.ics", "utf8");

test("Daily startup, navigation, create, handwriting return, reopen and failed refresh", async () => {
  const exports = {};
  let current = true,
    reads = 0,
    creates = 0,
    opens = 0,
    foreground,
    broken = false;
  const saved = {
    source: "demo.ics",
    data: calendar.parseCalendar(fixture),
    name: "架空",
    range: [6, 24],
    lastSuccess: "2026-12-01T00:00:00Z",
  };
  const files = {
    load: async () => JSON.stringify(saved),
    save: async () => {},
    readICS: async () => {
      reads++;
      if (broken) throw Error();
      return fixture;
    },
  };
  const device = {
    files,
    observeHostReturn: () => ({ remove() {} }),
    permission: async () => {},
    inspect: async (day) => ({ exists: !current, path: day }),
    create: async (day, rows) => {
      assert.equal(rows.length, saved.data ? 5 : 0);
      current = false;
      creates++;
      return day;
    },
    open: async () => {
      opens++;
    },
  };
  const rn = {
    SafeAreaView: "Area",
    ScrollView: "Scroll",
    View: "View",
    Text: "Text",
    TextInput: "Input",
    Pressable: "Press",
    StyleSheet: { create: (v) => v },
    AppState: {
      addEventListener: (_type, cb) => {
        foreground = cb;
        return { remove() {} };
      },
    },
  };
  const compiled = transformFileSync("src/App.js", {
    babelrc: false,
    configFile: false,
    plugins: [
      "@babel/plugin-transform-react-jsx",
      "@babel/plugin-transform-modules-commonjs",
    ],
  });
  vm.runInNewContext(compiled.code, {
    exports,
    Date,
    require: (name) => {
      if (name === "react") return React;
      if (name === "react-native") return rn;
      if (name === "./device") return device;
      if (name === "./Navigator") return { Navigator: () => null };
      if (name === "./floatingTab")
        return {
          floatingTab: { enabled: async () => false },
          observeTabLaunch: () => () => {},
        };
      return require("../src/" + name.slice(2));
    },
  });
  let app;
  await act(async () => {
    app = renderer.create(React.createElement(exports.default));
  });
  function button(label) {
    return app.root
      .findAllByType("Press")
      .find((x) => x.findAllByType("Text")[0]?.children.join("") === label);
  }
  async function press(label) {
    const b = button(label);
    assert.ok(b);
    assert.ok(!b.props.disabled);
    await act(async () => {
      await b.props.onPress();
    });
  }
  await press("今日");
  await act(async () =>
    app.root.findByType("Input").props.onChangeText("2026-12-01"),
  );
  await press("移動");
  assert.equal(reads, 1);
  assert.equal(creates, 0);
  await press("作成");
  assert.equal(creates, 1);
  assert.equal(opens, 1);
  await act(async () => foreground("active"));
  assert.equal(app.root.findByType("Input").props.value, "2026-12-01");
  await press("表示");
  assert.equal(creates, 1);
  assert.equal(opens, 2);
  assert.equal(reads, 1);
  await act(async () => app.unmount());
  await act(async () => {
    app = renderer.create(React.createElement(exports.default));
  });
  assert.equal(app.root.findByType("Input").props.value, "2026-12-01");
  assert.equal(reads, 1);
  broken = true;
  await press("更新");
  assert.equal(reads, 2);
  assert.ok(
    app.root
      .findAllByType("Text")
      .some((t) => t.children.includes("紙工作の練習")),
  );
  assert.ok(
    app.root.findAllByType("Text").some((t) => t.children.includes("取得失敗")),
  );
  await act(async () => app.unmount());
  current = true;
  saved.source = null;
  saved.data = null;
  saved.lastSuccess = null;
  await act(async () => {
    app = renderer.create(React.createElement(exports.default));
  });
  if (button("今日") && !app.root.findAllByType("Input").length)
    await press("今日");
  await press("作成");
  await press("戻る");
  assert.equal(creates, 1);
  await press("作成");
  await press("予定なしで作成");
  assert.equal(creates, 2);
  await act(async () => app.unmount());
});
