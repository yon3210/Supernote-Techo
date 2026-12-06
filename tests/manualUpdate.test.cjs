// Issue #10: manual update only, and the update mark (icon A-1). PC tests only.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const React = require("react");
const { act, create } = require("react-test-renderer");
const { transformFileSync } = require("@babel/core");
const vm = require("node:vm");
const { updateMark } = require("../src/updateMark");
const { scheduleInput, VERSION, PAPER_VERSION, LAYER } = require("../src/noteSchedule");

const hashes = async (values) =>
  values.map((value) => crypto.createHash("sha256").update(value).digest("hex"));
const event = (day, hour, title) => {
  const [y, m, d] = day.split("-").map(Number);
  return { title, start: +new Date(y, m - 1, d, hour), end: +new Date(y, m - 1, d, hour + 1) };
};
async function manifestFor(record, entries) {
  const input = scheduleInput(record, entries);
  const pageHashes = await hashes(input.pages);
  return JSON.stringify({
    version: VERSION,
    paperVersion: PAPER_VERSION,
    layer: LAYER,
    ...record,
    range: [6, 24],
    pages: pageHashes.map((hash) => ({ width: 1404, height: 1872, template: "t", hash })),
    applied: input.pages,
  });
}
const fetched = [{ id: "a", visible: true, status: "取得成功", data: "x" }];

test("update mark: additions, changes and deletions inside the drawn period, and nothing outside it", async () => {
  const day = "2026-12-16";
  const record = { day, kind: "week" };
  const base = (date) => (date === "2026-12-16" ? [event(date, 9, "架空A")] : []);
  const metadata = await manifestFor(record, base);
  const mark = (entries) => updateMark({ metadata, sources: fetched, entries, hashes });
  assert.equal(await mark(base), null);
  // Added (weekend page), changed, deleted.
  assert.equal(await mark((date) => [...base(date), ...(date === "2026-12-19" ? [event(date, 10, "架空B")] : [])]), "update");
  assert.equal(await mark((date) => (date === "2026-12-16" ? [event(date, 9, "架空A改")] : [])), "update");
  assert.equal(await mark(() => []), "update");
  // An event outside the week does not concern this note.
  assert.equal(await mark((date) => [...base(date), ...(date === "2026-12-21" ? [event(date, 9, "翌週")] : [])]), null);
});

test("update mark: gray dot for a failed, missing or unconfirmed fetch; black dot first", async () => {
  const day = "2026-12-01";
  const entries = () => [event(day, 9, "架空")];
  const changed = () => [event(day, 9, "架空改")];
  const metadata = await manifestFor({ day, kind: "day" }, entries);
  const base = { metadata, sources: fetched, entries, hashes };
  assert.equal(await updateMark(base), null);
  // Failed (last good data kept), not fetched, or still unconfirmed with no difference: gray.
  const failed = [{ visible: true, status: "取得失敗", data: "x" }];
  assert.equal(await updateMark({ ...base, sources: failed }), "fetch");
  assert.equal(await updateMark({ ...base, sources: [{ visible: true }] }), "fetch");
  assert.equal(await updateMark({ ...base, sources: [...fetched, { visible: true, status: "取得中", data: "x" }] }), "fetch");
  // A calendar never fetched leaves any difference unconfirmed: gray, not black.
  assert.equal(await updateMark({ ...base, entries: changed, sources: [...fetched, { visible: true }] }), "fetch");
  // A known difference stays black when a later fetch fails (also a partial failure).
  assert.equal(await updateMark({ ...base, entries: changed, sources: failed }), "update");
  assert.equal(await updateMark({ ...base, entries: changed, sources: [...fetched, ...failed] }), "update");
  // A hidden calendar's fetch state does not matter.
  assert.equal(await updateMark({ ...base, sources: [...fetched, { visible: false, status: "取得失敗" }] }), null);
  // Needs-another-update states are black even while the fetch is unconfirmed.
  for (const extra of [{ pending: true }, { flagged: true }, { metadata: "{broken" }])
    assert.equal(await updateMark({ ...base, sources: [{ visible: true }], ...extra }), "update");
  assert.equal(await updateMark({ ...base, hashes: async () => { throw Error("hash"); } }), "update");
  // A successful fetch that matches the note clears the gray dot.
  assert.equal(await updateMark({ ...base, sources: fetched }), null);
});

test("update mark: notes without updatable metadata stay viewable without a mark", async () => {
  const entries = () => [];
  const unfetched = [{ visible: true }];
  assert.equal(await updateMark({ metadata: null, sources: unfetched, entries, hashes }), null);
  assert.equal(
    await updateMark({ metadata: JSON.stringify({ version: 1, pages: [] }), sources: unfetched, entries, hashes }),
    null,
  );
});

test("navigator: a tap only shows a note, a long press fetches and updates, and the needs-update flag persists", async () => {
  const date = "2021-01-01";
  let savedSettings = JSON.stringify({
    calendars: [{ id: "local", number: 1, kind: "file", name: "架空", source: "fake.ics" }],
  });
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Planner//Test//EN", "BEGIN:VEVENT", "UID:x",
    "DTSTAMP:20201201T000000Z", "DTSTART:20210101T010000Z", "DTEND:20210101T020000Z",
    "SUMMARY:架空", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  let reads = 0;
  let foreground;
  const calls = [];
  let openPath = null;
  let nextUpdate = async () => "updated";
  const device = {
    files: {
      load: async () => savedSettings,
      save: async (json) => { savedSettings = json; },
      readICS: async () => { reads++; return ics; },
      peekSchedule: async () => ({ metadata: null, pending: false }),
      scheduleHashes: hashes,
    },
    permission: async () => {},
    requestInternet: async () => true,
    moveNoteRoot: async () => "techo",
    lastRootMove: () => null,
    observeHostReturn: (callback) => { foreground = callback; return { remove() {} }; },
    updateSchedule: async (...args) => { calls.push(["update", args[0], args[4]]); return nextUpdate(); },
    inspect: async (key) => ({ exists: true, path: "/Note/" + key }),
    create: async () => assert.fail("no note is created"),
    open: async (path) => calls.push(["open", path]),
    isOpen: async (path) => path === openPath,
    showOpenNote: async () => calls.push(["show"]),
    SAVE_FAILED: "ノートを保存できなかったため、切り替えを中止しました。もう一度押してください。",
  };
  const rn = Object.fromEntries(
    ["SafeAreaView", "ScrollView", "View", "Text", "TextInput", "Pressable"].map((n) => [n, n]),
  );
  rn.StyleSheet = { create: (styles) => styles };
  rn.AppState = { addEventListener: () => ({ remove() {} }) };
  rn.Alert = { alert() {} };
  const exports = {};
  vm.runInNewContext(transformFileSync("src/App.js").code, {
    exports,
    console: { warn() {} },
    require(name) {
      if (name === "react-native") return rn;
      if (name === "./device") return device;
      if (name === "./Navigator") return { Navigator: () => null };
      if (name === "./floatingTab")
        return {
          floatingTab: { enabled: async () => false },
          observeTabLaunch: () => () => {},
          closeTabLaunch: async () => true,
        };
      if (name === "./calendar") return { ...require("../src/calendar"), dayKey: () => date };
      return name.startsWith("./") ? require("../src/" + name.slice(2)) : require(name);
    },
  });
  const previousAct = global.IS_REACT_ACT_ENVIRONMENT;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let view;
  try {
    await act(async () => {
      view = create(React.createElement(exports.default, { navigator: true }));
    });
    const props = () => view.root.findAll((node) => node.type?.name === "Navigator")[0].props;
    assert.equal(reads, 1); // the existing startup fetch is kept
    await act(async () => foreground());
    assert.deepEqual(calls, []); // startup, fetch and return never update a note

    // A tap shows the note without fetching or updating it.
    await act(async () => props().requestNote("day"));
    assert.deepEqual(calls, [["open", "/Note/" + date]]);
    assert.equal(reads, 1);
    // Already open: return to it instead of opening it again.
    calls.length = 0;
    openPath = "/Note/" + date;
    await act(async () => props().requestNote("day"));
    assert.deepEqual(calls, [["show"]]);

    // A long press whose open-note restore fails marks the key as needing an update.
    calls.length = 0;
    nextUpdate = async () => { throw Object.assign(Error("x"), { needsUpdate: true }); };
    await act(async () => props().updateNote("day"));
    assert.equal(reads, 2);
    assert.deepEqual(calls, [["update", date, true], ["show"]]);
    assert.deepEqual(JSON.parse(savedSettings).scheduleNeedsUpdate, { [date]: true });
    assert.equal(props().updates.day, "update");
    // A tap neither clears the flag nor updates.
    calls.length = 0;
    await act(async () => props().requestNote("day"));
    assert.deepEqual(calls, [["show"]]);
    assert.equal(props().updates.day, "update");
    // Only a successful manual update clears it.
    nextUpdate = async () => "updated";
    await act(async () => props().updateNote("day"));
    assert.deepEqual(JSON.parse(savedSettings).scheduleNeedsUpdate, {});
    assert.equal(props().updates.day, null);

    // Issue #8: the file screen is uncovered; a failure says why and frees the controls.
    openPath = null;
    calls.length = 0;
    device.open = async (path) => { calls.push(["open", path]); return "fileList"; };
    await act(async () => props().requestNote("day"));
    assert.deepEqual(calls, [["open", "/Note/" + date], ["show"]]);
    device.open = async () => {
      throw Object.assign(Error("ノートもファイル画面も開けませんでした。もう一度押してください。"), { plannerDetail: true });
    };
    await act(async () => props().requestNote("day"));
    assert.equal(props().notice, "ノートもファイル画面も開けませんでした。もう一度押してください。");
    assert.equal(props().busy, false);
    // Issue #18: the shown note could not be saved: the reason is shown, the controls
    // are free, and a new press tries again.
    device.open = async () => {
      throw Object.assign(Error(device.SAVE_FAILED), { plannerDetail: true, saveFailed: true });
    };
    await act(async () => props().requestNote("day"));
    assert.equal(props().notice, device.SAVE_FAILED);
    assert.equal(props().busy, false);
    calls.length = 0;
    device.open = async (path) => calls.push(["open", path]);
    await act(async () => props().requestNote("day"));
    assert.deepEqual(calls, [["open", "/Note/" + date]]);
    device.open = async () => {
      throw Object.assign(Error("ノートもファイル画面も開けませんでした。もう一度押してください。"), { plannerDetail: true });
    };
    await act(async () => props().requestNote("day"));

    // Issue #9: a saved success leaves no fetch line; the note notice stays separate.
    assert.deepEqual(props().fetchLines, []);
    device.files.readICS = async () => { throw Error("read"); };
    await act(async () => props().refresh());
    assert.deepEqual(props().fetchLines, ["架空：ファイルを読み込めません（前回取得した予定を表示）"]);
    assert.equal(props().notice, "ノートもファイル画面も開けませんでした。もう一度押してください。");
    // A fetched result that could not be saved is not shown as done.
    device.files.readICS = async () => ics;
    const save = device.files.save;
    device.files.save = async () => { throw Error("save"); };
    await act(async () => props().refresh());
    assert.deepEqual(props().fetchLines, ["架空：保存できませんでした（前回取得した予定を表示）"]);
    device.files.save = save;
    await act(async () => props().refresh());
    assert.deepEqual(props().fetchLines, []);
  } finally {
    if (view) await act(async () => view.unmount());
    global.IS_REACT_ACT_ENVIRONMENT = previousAct;
  }
});
