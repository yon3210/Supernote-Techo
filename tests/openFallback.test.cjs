// Issue #8 option A: open a planner note directly, or hand it to the standard file
// screen only when the host refuses openFile (102/118). PC tests with a mocked SDK.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { transformFileSync } = require("@babel/core");
const vm = require("node:vm");

const code = transformFileSync("src/device.js", {
  configFile: false,
  babelrc: false,
  plugins: ["@babel/plugin-transform-modules-commonjs"],
}).code;
const never = () => new Promise(() => {});
const refused = (code) => ({ success: false, error: { code, message: "x" } });

function load({ openFile, openFilePath, current = async () => ({ success: true, result: "/storage/emulated/0/Note/Other.note" }), save = async () => ({ success: true, result: true }), page = async () => ({ success: true, result: 0 }), files = {}, granted = 1 }) {
  const calls = [];
  const sdk = {
    PluginManager: { hasPermission: async () => granted, requestPermission: async () => assert.fail("never asks") },
    PluginNoteAPI: {
      saveCurrentNote: () => {
        calls.push("save");
        return save();
      },
    },
    RattaFileSelector: {},
    Element: {},
    TextBox: {},
    Geometry: {},
    PluginCommAPI: {
      getCurrentFilePath: async () => {
        calls.push("current");
        return current();
      },
      getCurrentPageNum: async () => {
        calls.push("page");
        return page();
      },
    },
    PluginFileAPI: {
      openFile: (path, page) => {
        calls.push(["openFile", path, page]);
        return openFile();
      },
    },
    FileUtils: {
      openFilePath: (path) => {
        calls.push(["openFilePath", path]);
        return openFilePath();
      },
    },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    console: { warn() {} },
    // Every wait ends at once: a call that never answers times out.
    setTimeout: (callback) => setImmediate(callback),
    clearTimeout: () => {},
    require: (name) =>
      name === "react-native"
        ? { NativeModules: { NomadPlannerFiles: files } }
        : name === "sn-plugin-lib"
          ? sdk
          : name === "./filePicker" // Issue #17; covered by filePicker.test.cjs
            ? { selectFile() {}, abandonPick() {} }
            : require(`../src/${name.slice(2)}`),
  });
  return { device: exports, calls };
}
const path = "/storage/emulated/0/Note/Planner/2026/12/2026-12-28.note";
// Issue #18: a note is in the editor (current file + page), and it is saved first.
const SAVED = ["current", "page", "save"];

test("open: success shows the note directly, with no file screen", async () => {
  const { device, calls } = load({ openFile: async () => ({ success: true, result: true }) });
  assert.equal(await device.open(path), "opened");
  assert.deepEqual(calls, [...SAVED, ["openFile", path, 0]]);
});

test("open: 102 and 118 hand only this note to the standard file screen", async () => {
  for (const code of [102, 118]) {
    const { device, calls } = load({ openFile: async () => refused(code), openFilePath: async () => true });
    assert.equal(await device.open(path), "fileList");
    assert.deepEqual(calls, [...SAVED, ["openFile", path, 0], ["openFilePath", path]]);
  }
});

test("open: no answer from openFile never starts a second screen change", async () => {
  const { device, calls } = load({ openFile: never, openFilePath: async () => assert.fail("no fallback") });
  await assert.rejects(device.open(path), (error) => error.plannerDetail && error.openTimeout);
  assert.deepEqual(calls, [...SAVED, ["openFile", path, 0]]);
});

test("open: other failures keep the current failure; a failed file screen is reported", async () => {
  const other = load({ openFile: async () => refused(105), openFilePath: async () => assert.fail("no fallback") });
  await assert.rejects(other.device.open(path), /標準ノートを開けません/);
  assert.deepEqual(other.calls, [...SAVED, ["openFile", path, 0]]);
  for (const openFilePath of [async () => false, async () => { throw Error("x"); }, never]) {
    const { device } = load({ openFile: async () => refused(118), openFilePath });
    await assert.rejects(device.open(path), (error) => error.plannerDetail && !error.openTimeout);
  }
});

// Issue #18: openFile replaced the shown note without the note app's save, and a
// lasso move made since the last save was lost (device test 2026-12-06).
test("Issue #18: open and openDirect save the shown note before openFile", async () => {
  const opened = async () => ({ success: true, result: true });
  const a = load({ openFile: opened });
  assert.equal(await a.device.open(path), "opened");
  assert.deepEqual(a.calls, [...SAVED, ["openFile", path, 0]]);
  const b = load({ openFile: opened });
  assert.equal(await b.device.openDirect(path), "opened");
  assert.deepEqual(b.calls, [...SAVED, ["openFile", path, 0]]);
});

// Review of #18 (2026-12-06): a failed, throwing or unanswered save stops the switch.
const SAVE_FAILURES = [
  ["failed", async () => refused(118)],
  ["false", async () => ({ success: true, result: false })],
  ["throws", async () => { throw Error("x"); }],
  ["rejects", () => Promise.reject(Error("x"))],
  ["no answer", never],
];
test("Issue #18: a failed save stops open (navigator) with a notice, nothing is opened", async () => {
  for (const [, save] of SAVE_FAILURES) {
    const { device, calls } = load({ openFile: async () => assert.fail("no switch"), openFilePath: async () => assert.fail("no fallback"), save });
    await assert.rejects(device.open(path), (error) => error.plannerDetail && error.saveFailed && error.message === device.SAVE_FAILED);
    assert.deepEqual(calls, SAVED);
  }
});

test("Issue #18: a failed save stops openDirect (tab) as unsaved, nothing is opened", async () => {
  for (const [, save] of SAVE_FAILURES) {
    const { device, calls } = load({ openFile: async () => assert.fail("no switch"), save });
    assert.equal(await device.openDirect(path), "unsaved");
    assert.deepEqual(calls, SAVED);
  }
});

test("Issue #18: a save answering after its timeout never opens the note later", async () => {
  let answer;
  const late = () => new Promise((resolve) => (answer = resolve));
  for (const run of [(d) => assert.rejects(d.open(path)), async (d) => assert.equal(await d.openDirect(path), "unsaved")]) {
    const { device, calls } = load({ openFile: async () => assert.fail("no switch"), save: late });
    await run(device);
    answer({ success: true, result: true });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, SAVED);
  }
});

test("Issue #18: with no note in the editor (confirmed) the save is skipped and the switch goes on", async () => {
  const none = [
    { current: async () => ({ success: true, result: null }) },
    { current: async () => ({ success: true, result: "" }) },
    { page: async () => refused(118) },
    { page: async () => refused(102) },
  ];
  for (const host of none) {
    const save = async () => assert.fail("no save");
    const a = load({ ...host, save, openFile: async () => refused(118), openFilePath: async () => true });
    assert.equal(await a.device.open(path), "fileList");
    assert.ok(!a.calls.includes("save"));
    const b = load({ ...host, save, openFile: async () => ({ success: true, result: true }) });
    assert.equal(await b.device.openDirect(path), "opened");
    assert.ok(!b.calls.includes("save"));
  }
});

test("Issue #18: an unclear editor state is not taken as no note: the note is saved", async () => {
  const unclear = [
    { current: never },
    { current: async () => refused(105) },
    { current: async () => { throw Error("x"); } },
    { current: async () => ({ success: true, result: 3 }) },
    { page: never },
    { page: async () => refused(105) },
  ];
  for (const host of unclear) {
    const ok = load({ ...host, openFile: async () => ({ success: true, result: true }) });
    assert.equal(await ok.device.openDirect(path), "opened");
    assert.ok(ok.calls.includes("save"));
    const failed = load({ ...host, save: async () => refused(118), openFile: async () => assert.fail("no switch") });
    assert.equal(await failed.device.openDirect(path), "unsaved");
  }
});

test("isOpen: a host that does not answer counts as not shown", async () => {
  assert.equal(await load({ current: never }).device.isOpen(path), false);
  assert.equal(await load({ current: async () => ({ success: true, result: path }) }).device.isOpen(path), true);
  assert.equal(await load({ current: async () => ({ success: true, result: "/other.note" }) }).device.isOpen(path), false);
  // The note app's last file while its editor is not in front (file screen): not shown.
  const shownPath = async () => ({ success: true, result: path });
  for (const page of [async () => refused(118), async () => refused(102), never])
    assert.equal(await load({ current: shownPath, page }).device.isOpen(path), false);
});

test("v1.1.0 moveNoteRoot: never while the note app holds an old-folder note, never asks", async () => {
  const moves = [];
  const files = (root) => ({
    noteRootName: async () => root,
    moveNoteRoot: async () => (moves.push(root), "moved"),
  });
  const held = async () => ({ success: true, result: path });
  // A Note/Planner note in the note app, shown or not (its editor keeps the path): postponed.
  for (const page of [undefined, async () => refused(118)]) {
    const { device } = load({ current: held, page, files: files("Note/Planner") });
    assert.equal(await device.moveNoteRoot(), "later");
    assert.equal(device.lastRootMove(), "later");
  }
  // No clear answer from the host: postponed.
  assert.equal(await load({ current: never, files: files("Note/Planner") }).device.moveNoteRoot(), "later");
  // Another note, or none: moved.
  for (const current of [
    async () => ({ success: true, result: "/storage/emulated/0/Note/Other/x.note" }),
    async () => ({ success: true, result: null }),
  ])
    assert.equal(await load({ current, files: files("Note/Planner") }).device.moveNoteRoot(), "moved");
  // Already Techo: no move call. No file permission: postponed without asking.
  assert.equal(await load({ current: held, files: files("Note/Techo") }).device.moveNoteRoot(), "techo");
  assert.equal(await load({ current: held, granted: 0, files: files("Note/Planner") }).device.moveNoteRoot(), "later");
  // A failing native move is postponed, not thrown.
  const failing = { noteRootName: async () => "Note/Planner", moveNoteRoot: async () => { throw Error("x"); } };
  assert.equal(await load({ current: async () => ({ success: true, result: null }), files: failing }).device.moveNoteRoot(), "later");
  assert.deepEqual(moves, ["Note/Planner", "Note/Planner"]);
});