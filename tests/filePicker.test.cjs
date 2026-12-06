// Issue #17: the file picker above a floating-tab view, giving up a pick that does
// not answer, and one picker at a time.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { transformFileSync } = require("@babel/core");

const { code } = transformFileSync("src/filePicker.js", {
  configFile: false,
  babelrc: false,
  plugins: ["@babel/plugin-transform-modules-commonjs"],
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

// A fresh module with a fake host. tab: the view was shown by a tab tap.
function setup({ tab = false, closeAnswer = true } = {}) {
  const log = [];
  const picks = [];
  const host = {
    shown: true,
    tab,
    hold: null,
  };
  const sdk = {
    RattaFileSelector: {
      selectFile: (options) => {
        log.push("select");
        const answer = deferred();
        picks.push({ options, ...answer });
        return answer.promise;
      },
    },
  };
  const floating = {
    showTabLaunch: async () => {
      log.push("show");
      host.shown = true;
      return true;
    },
    shownFromTab: () => host.shown && host.tab,
    pluginViewShown: () => host.shown,
    closeTabLaunch: async () => {
      log.push("close");
      if (closeAnswer === true) host.shown = false;
      return closeAnswer;
    },
    holdTabTaps: (handler) => {
      log.push("hold");
      host.hold = handler;
      return () => {
        log.push("release");
        if (host.hold === handler) host.hold = null;
      };
    },
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (name) => (name === "sn-plugin-lib" ? sdk : floating),
  });
  return { picker: exports, log, picks, host };
}
const options = { suffixList: ["ics"] };

test("plugin menu: the host moves the view, the picker answer is returned", async () => {
  const { picker, log, picks } = setup();
  const order = [];
  const pick = picker.selectFile(options, async () => order.push("permission"));
  await settle();
  assert.deepEqual(order, ["permission"]);
  assert.deepEqual(log, ["select"]);
  assert.equal(picks[0].options, options);
  picks[0].resolve(["/storage/emulated/0/Document/fictional.ics"]);
  assert.deepEqual(await pick, ["/storage/emulated/0/Document/fictional.ics"]);
  assert.deepEqual(log, ["select"]);
});

test("floating tab: the view steps aside for the picker and comes back after it", async () => {
  const { picker, log, picks, host } = setup({ tab: true });
  const pick = picker.selectFile(options, async () => {});
  await settle();
  assert.deepEqual(log, ["hold", "close", "select"]);
  assert.equal(host.shown, false);
  picks[0].resolve(null); // cancelled in the picker
  assert.equal(await pick, null);
  assert.deepEqual(log, ["hold", "close", "select", "release", "show"]);
  assert.equal(host.hold, null);

  // The host showed the view again by itself: no second show.
  const again = picker.selectFile(options, async () => {});
  await settle();
  host.shown = true;
  picks[1].resolve(["/storage/emulated/0/Document/fictional.ics"]);
  assert.deepEqual(await again, ["/storage/emulated/0/Document/fictional.ics"]);
  assert.equal(log.filter((entry) => entry === "show").length, 1);
});

test("an abandoned pick ends at once; its late answer is ignored and no second picker opens", async () => {
  const { picker, log, picks, host } = setup({ tab: true });
  const first = picker.selectFile(options, async () => {});
  await settle();
  // 取消 / back, or a tab tap while the view is aside (the tab hold).
  host.hold();
  assert.equal(await first, null);
  assert.equal(host.shown, true, "the dialog is shown again");

  // Selecting again waits for the picker that is still open: it is not opened twice.
  const second = picker.selectFile(options, async () => {});
  await settle();
  assert.equal(picks.length, 1);
  assert.equal(
    host.shown,
    false,
    "the view steps aside to show the open picker",
  );
  picks[0].resolve(["/storage/emulated/0/Document/fictional.ics"]);
  assert.deepEqual(await second, [
    "/storage/emulated/0/Document/fictional.ics",
  ]);

  // A pick abandoned for good: the late answer reaches no one.
  const third = picker.selectFile(options, async () => {});
  await settle();
  picker.abandonPick();
  assert.equal(await third, null);
  picks[1].resolve(["/storage/emulated/0/Document/late.ics"]);
  await settle();
  assert.equal(picks.length, 2);
  assert.equal(log.filter((entry) => entry === "select").length, 2);
});

test("a pick given up during the permission request never opens the picker", async () => {
  const { picker, log } = setup({ tab: true });
  const permission = deferred();
  const pick = picker.selectFile(options, () => permission.promise);
  picker.abandonPick();
  assert.equal(await pick, null);
  permission.resolve();
  await settle();
  assert.deepEqual(log, []);
});

test("refused permission, a host error or a view that cannot step aside leave the dialog usable", async () => {
  {
    const { picker, log } = setup({ tab: true });
    await assert.rejects(
      picker.selectFile(options, async () => {
        throw Error("ファイル権限が必要です");
      }),
    );
    assert.deepEqual(log, []);
  }
  {
    const { picker, log, host } = setup({ tab: true, closeAnswer: false });
    await assert.rejects(picker.selectFile(options, async () => {}));
    assert.deepEqual(
      log,
      ["hold", "close", "release"],
      "no picker under the view",
    );
    assert.equal(host.hold, null);
  }
  {
    const { picker, log, picks, host } = setup({ tab: true });
    const pick = picker.selectFile(options, async () => {});
    await settle();
    picks[0].reject(Error("select File is error"));
    await assert.rejects(pick);
    assert.equal(host.shown, true);
    assert.deepEqual(log, ["hold", "close", "select", "release", "show"]);
    // The failed picker is not reused.
    const next = picker.selectFile(options, async () => {});
    await settle();
    assert.equal(picks.length, 2);
    picks[1].resolve(null);
    assert.equal(await next, null);
  }
});
