// Exercise the actual JS device adapter with an in-memory host. No device claims.
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { transformFileSync } = require("@babel/core"),
  vm = require("node:vm");
const code = transformFileSync("src/device.js", {
  configFile: false,
  babelrc: false,
  plugins: ["@babel/plugin-transform-modules-commonjs"],
}).code;
// Run the pinned SDK's actual JS validation. Only the Android bridge is mocked.
const path = require("node:path");
const sdkRoot = path.resolve("node_modules/sn-plugin-lib/lib/module");
const compiled = new Map();
function loadSDK(relative, bridge) {
  const file = path.resolve(sdkRoot, relative);
  if (!compiled.has(file))
    compiled.set(
      file,
      transformFileSync(file, {
        babelrc: false,
        configFile: false,
        plugins: ["@babel/plugin-transform-modules-commonjs"],
      }).code,
    );
  const exports = {};
  vm.runInNewContext(compiled.get(file), {
    exports,
    require: (name) =>
      name.endsWith("NativePluginAPI")
        ? bridge
        : loadSDK(path.resolve(path.dirname(file), name), bridge),
  });
  return exports;
}
function host(initial = false, fail = false, temporaryBackgrounds = false, purgeBackgrounds = false) {
  let exists = initial,
    count = 0,
    stored = [],
    canonical = [],
    deletionPages = [],
    metadata,
    replaced = 0,
    inspections = 0,
    blocked = false,
    failedPage = -1,
    current = "",
    pageCount = 1,
    opens = 0,
    creates = 0,
    publishes = 0,
    discards = 0,
    stageId = 0,
    reads = 0,
    sweeps = 0;
  const permissions = [];
  // SDK code 118 (HANDWRITING_APP_NO_START) injected into the next calls.
  const faults = { insert: 0, read: 0, other: null };
  const insertCalls = [];
  const discarded = [];
  const ok = (result) => ({ success: true, result });
  const unavailable = () => {
    reads++;
    if (faults.read > 0) {
      faults.read--;
      return { success: false, error: { code: faults.other ?? 118, message: "not open" } };
    }
    return null;
  };
  const templates = [];
  const backgroundMoves = [];
  let retained = false;
  const files = {
    temporaryBackgrounds,
    purgeBackgrounds,
    purgeVerifiedBackgrounds: async (_key, stage, count) => {
      assert.equal(stage, "stage");
      assert.equal(count, pageCount);
      assert.ok(retained && exists && metadata);
      backgroundMoves.push("purge");
    },
    stageBackground: async (_key, stage, lines, header) => {
      assert.equal(stage, "stage");
      await files.paperTemplate(lines, header);
      return header.second ? "/lab/weekend.png" : "/lab/mock-grid.png";
    },
    moveBackgrounds: async (_key, stage, restore) => {
      assert.equal(stage, "stage");
      assert.ok(exists && metadata);
      backgroundMoves.push(restore ? "restore" : "retain");
      retained = !restore;
    },
    inspect: async () => ({ path: "canonical", exists }),
    fitMonthTitles: async (titles) => titles,
    paperIcon: async (icon, bytes) => {
      assert.equal(icon, "B1");
      assert.equal(bytes, require("../src/source-icons.json").B1.split(",")[1]);
      return "/MyStyle/icon.png";
    },
    begin: async () => {
      count = 0;
      stored = [];
      stageId++;
      return "stage";
    },
    paperTemplate: async (lines, header) => {
      templates.push(header);
      assert.ok(
        lines.length > 0 &&
          lines.every(
            (line) => line.length === 6 && line.every(Number.isFinite),
          ),
      );
      return header.second ? "/MyStyle/weekend.png" : "/MyStyle/mock-grid.png";
    },
    scheduleHashes: async (values) =>
      values.map((value) =>
        require("node:crypto").createHash("sha256").update(value).digest("hex"),
      ),
    loadSchedule: async () => metadata,
    beginScheduleUpdate: async () => {
      inspections++;
      stageId++;
      stored = canonical.slice();
      count = stored.reduce(
        (highest, element) => Math.max(highest, element.numInPage),
        0,
      );
      return { stage: "stage", digest: "before" };
    },
    finishScheduleUpdate: async (_key, _stage, digest, updated) => {
      assert.equal(digest, "before");
      if (blocked) throw Error("中断");
      canonical = stored.slice();
      metadata = updated;
      replaced++;
    },
    discardScheduleUpdate: async () => {
      discarded.push(stageId);
      stored = [];
      return true;
    },
    publishScheduled: async (_key, _stage, manifest) => {
      metadata = manifest;
      canonical = stored.slice();
      publishes++;
      exists = true;
      return true;
    },
    discard: async () => {
      discards++;
      discarded.push(stageId);
      return !faults.undeletable;
    },
    // Ledger sweep: pending until the DELETE permission was asked for.
    sweepWorkFiles: async () => {
      sweeps++;
      return { pending: faults.undeletable && !permissions.includes("plugin.permission.FILE:DELETE") ? 1 : 0 };
    },
    // Issue #6: the open note is "canonical" and belongs to openKey.
    scheduleKeyForPath: async (file) => (file === "canonical" ? openKey : null),
    commitOpenScheduleUpdate: async (_key, previous, next) => {
      assert.equal(previous, metadata);
      JSON.parse(next);
      metadata = next;
      openCommits++;
      return true;
    },
  };
  // Issue #6: in-note API of the open note (the canonical file).
  let openKey = null,
    openCommits = 0,
    saves = 0;
  const refusedBatchPages = new Set();
  const refusedOnce = new Set();
  const inNote = (nums, els, page) => {
    canonical = canonical.filter(
      (row) => row.pageNum !== page || !nums.includes(row.numInPage),
    );
    let top = canonical.reduce((highest, row) => Math.max(highest, row.numInPage), count);
    for (const element of els) {
      assert.equal(element.pageNum, page);
      canonical.push({ ...element, numInPage: ++top });
    }
    count = top;
  };
  const bridge = {
    insertNotePage: async ({ page, template }) => {
      assert.equal(page, 1);
      assert.equal(template, temporaryBackgrounds ? "/lab/weekend.png" : "/MyStyle/weekend.png");
      if (fail === "page") return ok(false);
      pageCount++;
      return ok(true);
    },
    insertElements: async (path, page, els) => {
      assert.equal(path, "stage");
      assert.ok(page < pageCount);
      assert.ok(els.every((e) => e.pageNum === page));
      insertCalls.push({ stage: stageId, page, elements: els.length });
      if (faults.insert > 0) {
        faults.insert--;
        return { success: false, error: { code: 118, message: "not open" } };
      }
      assert.ok(
        els.length > 0 &&
          els.every((e) =>
            e.type === 700
              ? e.geometry.penWidth === 400 && e.thickness === 400
              : e.type === 200
                ? e.picture.picturePath === "/MyStyle/icon.png" &&
                  e.picture.rect.right - e.picture.rect.left === 19 &&
                  e.picture.rect.left === 132
                : e.type === 500 && e.textBox.textContentFull.trim(),
          ),
      );
      if (fail === "reject")
        return {
          success: false,
          error: { code: 107, message: "secret@example.invalid" },
        };
      if (fail !== true) {
        assert.ok(els.every((e) => e.layerNum === 1));
        for (const element of els)
          stored.push({ ...element, numInPage: ++count });
      }
      return ok(true);
    },
  };
  const fileAPI = loadSDK("sdk/PluginFileAPI.js", bridge).default;
  const sdk = {
    PluginManager: {
      hasPermission: async (name) => {
        if (!permissions.includes(name)) permissions.push(name);
        return 1;
      },
    },
    ...loadSDK("model/Element.js", bridge),
    PluginCommAPI: {
      getCurrentFilePath: async () => ok(current),
      getNoteSystemTemplates: async () => [
        { name: "style_5mm_engineering_grid" },
      ],
      createElement: async (type) => ok({ type, uuid: "test" }),
      recycleElement() {},
      batchUpdatePageElements: async (nums, els, page, layer) => {
        assert.equal(layer, 1);
        if (refusedBatchPages.has(page) || refusedOnce.delete(page))
          return { success: false, error: { code: 107, message: "refused" } };
        inNote(nums, els, page);
        return ok(true);
      },
      deletePageElements: async (nums, page, layer) => {
        assert.equal(layer, 1);
        inNote(nums, [], page);
        return ok(true);
      },
    },
    PluginNoteAPI: {
      saveCurrentNote: async () => {
        saves++;
        return ok(true);
      },
    },
    PluginFileAPI: {
      createNote: async ({ notePath, template }) => {
        assert.equal(notePath, "stage");
        assert.equal(template, temporaryBackgrounds ? "/lab/mock-grid.png" : "/MyStyle/mock-grid.png");
        creates++;
        // Issue #8: the host refuses createNote over non-note screens.
        if (faults.create != null) return { success: false, error: { code: faults.create, message: "x" } };
        return ok(true);
      },
      getPageSize: async () => ok({ width: 1404, height: 1872 }),
      insertLayer: async () => ok(true),
      getNotePageTemplate: async (path, page) => {
        if (path === "canonical" && (fail === "publishedBackground" ||
            (retained && fail === "retainedBackground"))) return ok(null);
        return ok({ name: "paper" + page, md5: "test" });
      },
      getLayers: async () =>
        ok([
          { layerId: 0, isCurrentLayer: true },
          { layerId: 1, name: "予定（自動更新）" },
        ]),
      getElements: async (page, file) =>
        ok((file === "canonical" ? canonical : stored).filter((row) => row.pageNum === page)),
      clearLayerElements: async (_file, page, layer) => {
        deletionPages.push(page);
        if (page === failedPage) return ok(false);
        stored = stored.filter(
          (row) => row.pageNum !== page || row.layerNum !== layer,
        );
        return ok(true);
      },
      getElementCounts: async () => unavailable() ?? ok(count),
      insertElements: fileAPI.insertElements,
      insertNotePage: fileAPI.insertNotePage,
      getNoteTotalPageNum: async () => ok(pageCount),
      openFile: async (path, page) => {
        assert.equal(path, "canonical");
        assert.equal(page, 0);
        opens++;
        return ok(true);
      },
    },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    console: { warn() {} },
    // Retry waits are not part of the behavior under test.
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
  return {
    adapter: exports,
    removeFixture() {
      exists = false;
    },
    counts: () => ({ creates, publishes, discards, opens }),
    faults,
    insertCalls,
    discarded,
    reads: () => reads,
    sweeps: () => sweeps,
    permissions,
    stageId: () => stageId,
    scheduleCounts: () => ({ inspections, replaced }),
    metadata: () => metadata,
    templates,
    backgroundMoves,
    sample: () => canonical.slice(),
    deletedFrom: () => deletionPages.slice(),
    eraseOne() {
      canonical.splice(
        canonical.findIndex((row) => row.layerNum === 1),
        1,
      );
    },
    inject: (element) =>
      canonical.push({ pageNum: 0, numInPage: 999, type: 0, ...element }),
    refusePage(page) {
      failedPage = page;
    },
    refuseWrite() {
      blocked = true;
    },
    setCurrent(path, key = null) {
      current = path;
      openKey = key;
    },
    refuseBatch(page) {
      refusedBatchPages.add(page);
    },
    refuseBatchOnce(page) {
      refusedOnce.add(page);
    },
    editMetadata(change) {
      metadata = JSON.stringify(change(JSON.parse(metadata)));
    },
    openCounts: () => ({ openCommits, saves }),
  };
}
test("Plan C retains PNGs only once the published note can be read back", async () => {
  const h = host(false, false, true);
  assert.equal(await h.adapter.create("2026-12-01", [], [6, 24]), "canonical");
  assert.deepEqual(h.backgroundMoves, ["retain"]);
});

test("Plan C preserves the original path if the published background cannot be verified", async () => {
  const h = host(false, "publishedBackground", true);
  assert.equal(await h.adapter.create("2026-12-01", [], [6, 24]), "canonical");
  assert.deepEqual(h.backgroundMoves, []);
});

test("Plan C restores PNGs when verification after retreat fails", async () => {
  const h = host(false, "retainedBackground", true);
  assert.equal(await h.adapter.create("2026-12-01", [], [6, 24]), "canonical");
  assert.deepEqual(h.backgroundMoves, ["retain", "restore"]);
});

test("Plan C purge runs after the published background is verified after retreat", async () => {
  const h = host(false, false, true, true);
  assert.equal(await h.adapter.create("2026-12-01", [], [6, 24]), "canonical");
  assert.deepEqual(h.backgroundMoves, ["retain", "purge"]);
});

test("Plan C purge leaves an unverified published background in its original place", async () => {
  const h = host(false, "publishedBackground", true, true);
  assert.equal(await h.adapter.create("2026-12-01", [], [6, 24]), "canonical");
  assert.deepEqual(h.backgroundMoves, []);
});
test("create and reopen invoke writes only once", async () => {
  const h = host();
  for (let i = 0; i < 2; i++)
    await h.adapter.open(await h.adapter.create("2026-12-01", [], [6, 24]));
  assert.deepEqual(h.counts(), {
    creates: 1,
    publishes: 1,
    discards: 1,
    opens: 2,
  });
});
test("existing notebook never receives a write", async () => {
  const h = host(true);
  await h.adapter.open(await h.adapter.create("2026-12-01", [], [6, 24]));
  assert.deepEqual(h.counts(), {
    creates: 0,
    publishes: 0,
    discards: 0,
    opens: 1,
  });
});
test("count mismatch prevents publication", async () => {
  const h = host(false, true);
  await assert.rejects(h.adapter.create("2026-12-01", [], [6, 24]));
  assert.deepEqual(h.counts(), {
    creates: 1,
    publishes: 0,
    discards: 1,
    opens: 0,
  });
});

test("SDK 0.2.3 rejects both 0.1.1 payload defects before native insertion", async () => {
  const api = loadSDK("sdk/PluginFileAPI.js", {
    insertElements() {
      assert.fail("unexpected native call");
    },
  }).default;
  for (const e of [
    {
      type: 700,
      geometry: {
        type: "straightLine",
        points: [
          { x: 1, y: 1 },
          { x: 1, y: 5 },
        ],
        penWidth: 1,
        penColor: 201,
        penType: 10,
      },
    },
    {
      type: 500,
      textBox: {
        textContentFull: "",
        textRect: { left: 1, top: 1, right: 10, bottom: 10 },
      },
    },
  ]) {
    const r = await api.insertElements("stage", 0, [e]);
    assert.equal(r.success, false);
    assert.equal(r.error.code, 107);
    assert.match(r.error.message, /penWidth|textContentFull/);
  }
});
test("partial insertion reports measured count and safe SDK error without publication", async () => {
  const h = host(false, "reject");
  await assert.rejects(
    h.adapter.create("2026-12-01", entriesForDay(data, "2026-12-01"), [6, 24]),
    (e) => {
      assert.match(
        e.message,
        /1\.1\.4.*insertElements.*実測増分 0.*code=107/,
      );
      assert.doesNotMatch(e.message, /secret@example/);
      return true;
    },
  );
  assert.equal(h.counts().publishes, 0);
});
process.env.TZ = "Asia/Tokyo";
const { parseCalendar, entriesForDay } = require("../src/calendar");
const data = parseCalendar(
  require("fs").readFileSync("fixtures/phase1-demo.ics", "utf8"),
);
for (const [day, n] of [
  ["2026-12-01", 5],
  ["2026-12-02", 1],
  ["2026-12-03", 1],
  ["2026-12-04", 0],
]) {
  test(day + " published with SDK-validated text", async () => {
    const h = host(true);
    const rows = entriesForDay(data, day);
    assert.equal(rows.length, n);
    h.removeFixture();
    await h.adapter.create(day, rows, [6, 24]);
    assert.equal(h.counts().publishes, 1);
  });
}

test("test notebook inserts two SDK validated bands, reopens without creating again", async () => {
  const h = host();
  await h.adapter.openBandTest();
  await h.adapter.openBandTest();
  assert.equal(h.counts().creates, 1);
  assert.equal(h.counts().opens, 2);
});
test("overlap bands retain their actual start, end and lane", () => {
  const { sheet } = require("../src/design");
  const t = (h, m) => new Date(2027, 0, 1, h, m).getTime();
  const rows = [
    { start: t(10, 0), end: t(11, 0), title: "紙工作" },
    { start: t(10, 30), end: t(11, 0), title: "配色" },
  ];
  const [a, b] = sheet("2027-01-01", rows, 1404, 1872, [6, 24])
    .filter((i) => i.band)
    .map((i) => i.band);
  assert.ok(b[0].x > a[0].x);
  assert.equal(a[1].y, b[1].y);
  assert.ok(Math.abs((a[1].y - a[0].y) / 2 - (b[1].y - b[0].y)) <= 1);
});

test("Monthly publishes the private event labels separately from its public template", async () => {
  const h = host();
  const day = "2026-12-18";
  const paper = require("../src/monthPaper").monthPaper(day, data);
  assert.ok(paper.labels.some((row) => row.text.includes("紙工作")));
  assert.ok(!JSON.stringify(paper.header).includes("紙工作"));
  const options = { monthKey: "2026-M12", monthPaper: paper };
  await h.adapter.create(day, [], [6, 24], options);
  await h.adapter.create(day, [], [6, 24], options);
  assert.equal(h.counts().publishes, 1);
});

test("two-page probe publishes only after both pages succeed", async () => {
  const pages = [false, true].map((second) => ({
    header: { weekly: true, second },
    lines: [[10, 10, 20, 20, 150, 1]],
    labels: [
      {
        text: "架空",
        font: 20,
        box: { left: 100, top: 100, right: 250, bottom: 140 },
      },
    ],
    bands: [
      {
        band: [
          { x: 70, y: 100 },
          { x: 70, y: 160 },
        ],
      },
    ],
  }));
  const create = (host) =>
    host.adapter.create("2026-12-14", [], [6, 24], { pages });
  const good = host();
  await create(good);
  assert.equal(good.counts().publishes, 1);
  const bad = host(false, "page");
  await assert.rejects(create(bad), /insertNotePage.*2ページ目/);
  assert.equal(bad.counts().publishes, 0);
});

test("daily timed labels reserve width for the name and source icon", () => {
  const { sheet, header } = require("../src/design");
  const key = "2027-01-01";
  const start = new Date(2027, 0, 1, 10).getTime();
  const rows = sheet(
    key,
    [
      {
        start,
        end: start + 3600000,
        title: "架空の長い予定",
        calendarIcon: "B1",
      },
    ],
    1404,
    1872,
  );
  const label = rows.find(({ icon }) => icon === "B1");
  assert.equal(label.text, "架空の長い予定");
  assert.equal(label.box.left, 118);
  assert.equal(rows.find(({ text }) => text === "06").box.left, 36);
  const hourRules = rows.filter(({ points }) => points?.[0].x === 92);
  assert.deepEqual(
    hourRules.map(({ points }) => points[0].y),
    Array.from({ length: 19 }, (_, i) => 468 + i * 72),
  );

  assert.ok(rows.some((item) => item.band && item.band[0].x === 100));
  assert.ok(
    rows.some((item) => item.points?.every((point) => point.x === 668)),
  );
  assert.equal(header(key, true).holiday, "元日");
  assert.equal(header(key, false).holiday, "");
});

test("approved calendar artwork is inserted separately from the page template", async () => {
  const h = host();
  const key = "2027-01-01";
  const mint = new Date(2027, 0, 1, 9).getTime();
  await h.adapter.create(
    key,
    [
      {
        start: mint,
        end: mint + 3600000,
        title: "架空の予定",
        calendarIcon: "B1",
      },
    ],
    [6, 24],
  );
  assert.equal(h.counts().publishes, 1);
});

test("configured daily time range keeps the first and last rules within the paper", () => {
  const { sheet } = require("../src/design");
  const rows = sheet("2027-01-01", [], 1404, 1872, [8, 21]);
  const rules = rows.filter(({ points }) => points?.[0].x === 92);
  assert.equal(rules.length, 14);
  assert.equal(rules[0].points[0].y, 468);
  assert.equal(rules.at(-1).points[0].y, 1764);
  const hourLabels = rows.filter(({ text }) => /^\d\d$/.test(text ?? ""));
  assert.equal(hourLabels[0].text, "08");
  assert.equal(hourLabels.at(-1).text, "21");
});

test("closed update changes generated rows only, skips unchanged files, and can restore erasure", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, [], [6, 24]);
  h.inject({ layerNum: 0, thickness: 7 });
  h.inject({ layerNum: 1, thickness: 8, numInPage: 998 });
  const empty = () => [];
  await h.adapter.updateSchedule(day, "canonical", empty);
  assert.deepEqual(h.scheduleCounts(), { inspections: 0, replaced: 0 });
  const event = {
    start: +new Date(2026, 11, 1, 10),
    end: +new Date(2026, 11, 1, 10, 45),
    title: "架空の変更",
  };
  const changed = () => [event];
  assert.equal(
    await h.adapter.updateSchedule(day, "canonical", changed),
    "updated",
  );
  assert.equal(
    h.sample().filter(({ layerNum }) => layerNum === 0)[0].thickness,
    7,
  );
  assert.ok(
    h
      .sample()
      .some((element) => element.textBox?.textContentFull === event.title),
  );
  assert.equal(
    await h.adapter.updateSchedule(day, "canonical", changed),
    "unchanged",
  );
  const generatedCount = h.sample().filter((row) => row.layerNum === 1).length;
  h.eraseOne();
  assert.equal(
    await h.adapter.updateSchedule(day, "canonical", changed),
    "unchanged",
  );
  assert.equal(
    await h.adapter.updateSchedule(day, "canonical", changed, undefined, true),
    "updated",
  );
  assert.equal(
    h.sample().filter((row) => row.layerNum === 1).length,
    generatedCount,
  );
  assert.deepEqual(h.scheduleCounts(), { inspections: 2, replaced: 2 });
});

test("open note and failed publication stop without replacing the original or advancing page hashes", async () => {
  for (const mode of ["open", "commit"]) {
    const h = host();
    const day = "2026-12-01";
    await h.adapter.create(day, [], [6, 24]);
    if (mode === "open") h.setCurrent("canonical");
    if (mode === "commit") h.refuseWrite();
    const before = h.sample();
    const meta = h.metadata();
    await assert.rejects(
      h.adapter.updateSchedule(day, "canonical", () => [], undefined, true),
    );
    assert.equal(h.scheduleCounts().replaced, 0);
    assert.deepEqual(h.sample(), before);
    assert.equal(h.metadata(), meta);
  }
  assert.equal(
    await host(true).adapter.updateSchedule(
      "2026-12-01",
      "canonical",
      () => [],
    ),
    "legacy",
  );
});

test("a weekend-only weekly change preserves the weekday page", async () => {
  const { weekPaper } = require("../src/weekPaper");
  const monday = "2026-12-14";
  const friday = "2026-12-18";
  const saturday = "2026-12-19";
  const event = (date, title) => {
    const [year, month, day] = date.split("-").map(Number);
    return {
      title,
      start: +new Date(year, month - 1, day, 9),
      end: +new Date(year, month - 1, day, 10),
    };
  };
  const old = (date) =>
    date === friday
      ? [event(friday, "架空平日")]
      : date === saturday
        ? [event(saturday, "架空旧週末")]
        : [];
  const next = (date) =>
    date === saturday ? [event(saturday, "架空新週末")] : old(date);
  const pages = [weekPaper(monday, old), weekPaper(monday, old, true)];
  pages[1].header.second = true;
  const key = "2026-12:2026-W51";
  const h = host();
  await h.adapter.create(monday, [], [6, 24], {
    monthKey: key,
    pages,
    scheduleEntries: old,
  });
  const firstPage = h.sample().filter((element) => element.pageNum === 0);
  assert.equal(
    await h.adapter.updateSchedule(key, "canonical", next),
    "updated",
  );
  assert.deepEqual(h.deletedFrom(), [1]);
  const before = h.sample();
  const metadata = h.metadata();
  h.refusePage(1);
  await assert.rejects(
    h.adapter.updateSchedule(key, "canonical", (date) =>
      date === friday || date === saturday ? [event(date, "架空の再変更")] : [],
    ),
    /消去/,
  );
  assert.deepEqual(h.deletedFrom(), [1, 0, 1]);
  assert.deepEqual(h.sample(), before);
  assert.equal(h.metadata(), metadata);
  assert.deepEqual(
    h.sample().filter((element) => element.pageNum === 0),
    firstPage,
  );
});

test("schedule refresh never rebuilds background, including a 0.5.0-style white template", async () => {
  const day = "2026-12-01";
  for (const shadeNonWorking of [false, true]) {
    const h = host();
    await h.adapter.create(day, [], [6, 24], { shadeNonWorking });
    assert.equal(h.templates[0].shades.length, shadeNonWorking ? 2 : 0);
    const before = JSON.parse(h.metadata());
    assert.equal(before.paperVersion, 1);
    assert.equal(await h.adapter.updateSchedule(day, "canonical", () => [], undefined, true), "updated");
    const after = JSON.parse(h.metadata());
    assert.equal(after.pages[0].template, before.pages[0].template);
    assert.equal(h.templates.length, 1);
  }
});


test("Monthly creation accepts a whitespace-only calendar title", async () => {
  const h = host();
  const day = "2026-12-01";
  const paper = require("../src/monthPaper").monthPaper(day, (date) => date === day ? [{ title: "  \t " }] : []);
  await h.adapter.create(day, [], [6, 24], {
    monthKey: "2026-M12",
    monthPaper: paper,
  });
  assert.equal(h.counts().publishes, 1);
});


// Issue #7: one insertElements call per page; SDK code 118 handling.
test("each page is drawn with a single insertElements call", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, entriesForDay(data, day), [6, 24]);
  assert.equal(h.insertCalls.length, 1);
  assert.ok(h.insertCalls[0].elements > 6);
  await h.adapter.updateSchedule(day, "canonical", () => entriesForDay(data, day), undefined, true);
  assert.equal(h.insertCalls.length, 2);
  assert.equal(h.insertCalls[1].elements, h.insertCalls[0].elements);
});

test("Issue #8: createNote refused with 102/118 asks to create from the note editor; other failures keep the diagnostic", async () => {
  for (const code of [102, 118]) {
    const h = host();
    h.faults.create = code;
    await assert.rejects(
      h.adapter.create("2026-12-01", [], [6, 24]),
      (error) => error.message === "ノートの新規作成は、ノート編集画面から行ってください。" &&
        error.plannerDetail === true && error.editorRequired === true,
    );
    assert.equal(h.counts().publishes, 0);
  }
  const h = host();
  h.faults.create = 104;
  await assert.rejects(
    h.adapter.create("2026-12-01", [], [6, 24]),
    (error) => /PluginFileAPI\.createNote.*API失敗 code=104/.test(error.message) && error.editorRequired !== true,
  );
});

test("a read-only call that meets code 118 is retried and the create succeeds", async () => {
  const h = host();
  h.faults.read = 2;
  await h.adapter.create("2026-12-01", entriesForDay(data, "2026-12-01"), [6, 24]);
  assert.equal(h.counts().publishes, 1);
  assert.equal(h.stageId(), 1);
});

test("code 118 on insertElements restarts the update from a fresh copy and never re-inserts into the failed copy", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, [], [6, 24]);
  h.inject({ layerNum: 0, thickness: 7 });
  const before = h.sample();
  h.faults.insert = 1;
  const changed = () => entriesForDay(data, day);
  assert.equal(await h.adapter.updateSchedule(day, "canonical", changed), "updated");
  assert.deepEqual(h.scheduleCounts(), { inspections: 2, replaced: 1 });
  const updates = h.insertCalls.filter(({ stage }) => stage > 1);
  assert.equal(updates.length, 2);
  assert.notEqual(updates[0].stage, updates[1].stage);
  assert.deepEqual(h.discarded.slice(-2), [2, 3]);
  assert.deepEqual(
    h.sample().filter(({ layerNum }) => layerNum === 0),
    before.filter(({ layerNum }) => layerNum === 0),
  );
});

test("a persistent code 118 stops after two attempts without replacing the original", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, [], [6, 24]);
  const before = h.sample();
  const meta = h.metadata();
  h.faults.insert = 5;
  await assert.rejects(
    h.adapter.updateSchedule(day, "canonical", () => entriesForDay(data, day)),
    (error) => error.transient === true && /code=118/.test(error.message),
  );
  assert.deepEqual(h.scheduleCounts(), { inspections: 2, replaced: 0 });
  assert.deepEqual(h.sample(), before);
  assert.equal(h.metadata(), meta);
  assert.deepEqual(h.discarded.slice(-2), [2, 3]);
});

test("other SDK failures do not restart", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, [], [6, 24]);
  h.faults.read = 1;
  h.faults.other = 104;
  await assert.rejects(h.adapter.updateSchedule(day, "canonical", () => entriesForDay(data, day)));
  assert.deepEqual(h.scheduleCounts(), { inspections: 1, replaced: 0 });
});

test("a create that meets code 118 on insertion discards its stage and starts once more", async () => {
  const h = host();
  h.faults.insert = 1;
  await h.adapter.create("2026-12-01", entriesForDay(data, "2026-12-01"), [6, 24]);
  assert.equal(h.counts().publishes, 1);
  assert.equal(h.stageId(), 2);
  assert.deepEqual(h.discarded, [1, 2]);
});

test("an expired one-time permission (1503) restarts once after asking for the permission again", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, [], [6, 24]);
  h.faults.read = 1;
  h.faults.other = 1503;
  assert.equal(
    await h.adapter.updateSchedule(day, "canonical", () => entriesForDay(data, day)),
    "updated",
  );
  assert.deepEqual(h.scheduleCounts(), { inspections: 2, replaced: 1 });
});

test("the delete permission is asked for only when a ledger work copy could not be deleted", async () => {
  const h = host();
  await h.adapter.create("2026-12-01", entriesForDay(data, "2026-12-01"), [6, 24]);
  assert.ok(!h.permissions.includes("plugin.permission.FILE:DELETE"));
  const other = host();
  other.faults.undeletable = true;
  other.faults.insert = 2;
  await assert.rejects(other.adapter.create("2026-12-01", entriesForDay(data, "2026-12-01"), [6, 24]));
  assert.ok(other.permissions.includes("plugin.permission.FILE:DELETE"));
  assert.ok(other.sweeps() >= 2);
});

// Issue #6 (A1): an open target note gets its schedule layer replaced in place.
function openWeek() {
  const { weekPaper } = require("../src/weekPaper");
  const monday = "2026-12-14";
  const event = (date, title) => {
    const [year, month, day] = date.split("-").map(Number);
    return { title, start: +new Date(year, month - 1, day, 9), end: +new Date(year, month - 1, day, 10) };
  };
  const old = (date) =>
    date === "2026-12-18" ? [event(date, "架空平日")] : date === "2026-12-19" ? [event(date, "架空旧週末")] : [];
  const next = (date) =>
    date === "2026-12-18" || date === "2026-12-19" ? [event(date, "架空の新予定")] : [];
  const pages = [weekPaper(monday, old), weekPaper(monday, old, true)];
  pages[1].header.second = true;
  return { monday, key: "2026-12:2026-W51", old, next, pages };
}
async function openWeekHost(w) {
  const h = host();
  await h.adapter.create(w.monday, [], [6, 24], { monthKey: w.key, pages: w.pages, scheduleEntries: w.old });
  return h;
}
const scheduleText = (h) =>
  h
    .sample()
    .filter((row) => row.layerNum === 1)
    .map((row) => row.pageNum + ":" + (row.textBox?.textContentFull ?? JSON.stringify(row.geometry?.points ?? null)))
    .sort();

test("open weekly note: both pages are replaced in place, handwriting kept, metadata stored", async () => {
  const w = openWeek();
  const h = await openWeekHost(w);
  h.inject({ layerNum: 0, thickness: 7 });
  h.setCurrent("canonical", w.key);
  const before = JSON.parse(h.metadata());
  assert.equal(await h.adapter.updateSchedule(w.key, "canonical", w.next), "updated");
  assert.deepEqual(h.scheduleCounts(), { inspections: 0, replaced: 0 });
  assert.deepEqual(h.openCounts(), { openCommits: 1, saves: 1 });
  assert.ok(h.sample().some((row) => row.layerNum === 0 && row.thickness === 7));
  const text = scheduleText(h).join("\n");
  assert.ok(text.includes("0:架空の新予定") && text.includes("1:架空の新予定"));
  assert.ok(!text.includes("架空旧週末") && !text.includes("架空平日"));
  const after = JSON.parse(h.metadata());
  assert.notEqual(after.pages[0].hash, before.pages[0].hash);
  assert.notEqual(after.pages[1].hash, before.pages[1].hash);
  assert.notDeepEqual(after.applied, before.applied);
  assert.equal(await h.adapter.updateSchedule(w.key, "canonical", w.next), "unchanged");
});

test("open weekly note: a failure on page 2 redraws page 1 to the old schedule and keeps metadata", async () => {
  const w = openWeek();
  const h = await openWeekHost(w);
  h.setCurrent("canonical", w.key);
  const text = scheduleText(h);
  const metadata = h.metadata();
  h.refuseBatchOnce(1);
  await assert.rejects(
    h.adapter.updateSchedule(w.key, "canonical", w.next),
    (error) => error.message === "予定を更新できなかったため、元の予定に戻しました" && error.restored === true,
  );
  assert.deepEqual(scheduleText(h), text);
  assert.equal(h.metadata(), metadata);
  assert.equal(h.openCounts().openCommits, 0);
});

test("open note without previous data or of another identity stops before writing", async () => {
  const w = openWeek();
  for (const mode of ["noApplied", "otherNote"]) {
    const h = await openWeekHost(w);
    if (mode === "noApplied") h.editMetadata(({ applied, ...rest }) => rest);
    h.setCurrent("canonical", mode === "otherNote" ? "2026-12:2026-W52" : w.key);
    const sample = h.sample();
    const metadata = h.metadata();
    await assert.rejects(
      h.adapter.updateSchedule(w.key, "canonical", w.next),
      mode === "noApplied" ? /前回の予定データがない/ : /更新対象として確認できません/,
    );
    assert.deepEqual(h.sample(), sample);
    assert.equal(h.metadata(), metadata);
    assert.deepEqual(h.openCounts(), { openCommits: 0, saves: 0 });
  }
});

test("open note: if the old schedule cannot be redrawn, the update is reported as needing a new update", async () => {
  const w = openWeek();
  const h = await openWeekHost(w);
  h.setCurrent("canonical", w.key);
  const metadata = h.metadata();
  h.refuseBatch(1);
  await assert.rejects(
    h.adapter.updateSchedule(w.key, "canonical", w.next),
    (error) => error.needsUpdate === true && /元の予定にも戻せませんでした/.test(error.message),
  );
  assert.equal(h.metadata(), metadata);
});

test("a closed update stores the page data it drew, matching the page hash", async () => {
  const h = host();
  const day = "2026-12-01";
  await h.adapter.create(day, [], [6, 24]);
  h.editMetadata(({ applied, ...rest }) => rest);
  assert.equal(await h.adapter.updateSchedule(day, "canonical", () => entriesForDay(data, day)), "updated");
  const { applied, pages } = JSON.parse(h.metadata());
  assert.equal(applied.length, 1);
  assert.equal(require("node:crypto").createHash("sha256").update(applied[0]).digest("hex"), pages[0].hash);
});
