import { NativeModules } from "react-native";
import {
  PluginManager,
  PluginCommAPI,
  PluginFileAPI,
  FileUtils,
  PluginNoteAPI,
  Element,
  TextBox,
  Geometry,
} from "sn-plugin-lib";
import { abandonPick, selectFile } from "./filePicker";
import sourceIcons from "./source-icons.json";
import { sheet, header, dailyShades, solarIcons } from "./design";
import {
  LAYER,
  LAYER_NAME,
  VERSION,
  PAPER_VERSION,
  scheduleInput,
  appliedInput,
  scheduledLayout,
} from "./noteSchedule";

export const files = NativeModules.NomadPlannerFiles;
// SDK 0.2.3 PluginAPIError.HANDWRITING_APP_NO_START (plugincommonlib.aar):
// "The handwriting app is not open, so related APIs cannot be called."
// Issue #7: observed when the Nomad went to sleep during a note write.
const HANDWRITING_APP_NO_START = 118;
// PERMISSION_NO_REQUEST_WRITE / _READ: a one-time file permission expired, e.g.
// when the Nomad slept mid-write. A restart asks for the permission again.
const PERMISSION_LOST = [1501, 1503];
// Read-only SDK calls are repeated after these waits (code 118 only); writes never are.
const READ_RETRY_WAITS = [500, 1000, 2000];
// A whole create/update attempt restarts once, from a fresh work copy.
const ATTEMPTS = 2;
const RESTART_WAIT = 2000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function sdkCode(response) {
  return Number.isSafeInteger(response?.error?.code) ? response.error.code : undefined;
}
function failed(response) {
  return !response?.success || response.result == null || response.result === false;
}
// Calls a read-only SDK API, waiting while the handwriting app is unavailable.
async function readWithRetry(task, retries) {
  let response = await task();
  for (const wait of READ_RETRY_WAITS) {
    if (!failed(response) || sdkCode(response) !== HANDWRITING_APP_NO_START) break;
    retries.count++;
    await pause(wait);
    response = await task();
  }
  return response;
}
// Keeps the screen on while a note is written; the lock times out by itself.
async function holdAwake() {
  try {
    return (await files.holdAwake?.(120000)) === true;
  } catch {
    return false;
  }
}
function releaseAwake(held) {
  if (held) files.releaseAwake?.().catch(() => {});
}
// Deletes a work copy. A failure is reported and left to the native sweep.
async function discardWork(remove, timings) {
  try {
    if ((await remove()) !== true) {
      timings.discardPending = (timings.discardPending ?? 0) + 1;
      await cleanupWork(timings);
    }
  } catch {
    timings.discardFailed = (timings.discardFailed ?? 0) + 1;
    console.warn("Planner: 作業ファイルを削除できませんでした。次回の操作で再整理します");
  }
}
// Issue #7 (approved 2026-12-05, option A): the plugin host denies deletion on
// shared storage without plugin.permission.FILE:DELETE. Ask for it only when a
// work copy in the native ledger could not be deleted; never throws.
async function cleanupWork(timings) {
  try {
    let result = await files.sweepWorkFiles?.();
    if (result?.pending > 0) {
      await permission("DELETE");
      result = await files.sweepWorkFiles();
    }
    if (result?.pending > 0) timings.workPending = result.pending;
  } catch {
    timings.workCleanupFailed = 1;
    console.warn("Planner: 作業ファイルの整理を完了できませんでした。次回の操作で再整理します");
  }
}
async function requestFilePermission(kind) {
  const name = "plugin.permission.FILE:" + kind;
  if ((await PluginManager.hasPermission(name)) === 1) return;
  if ((await PluginManager.requestPermission(name)) <= 0)
    throw Error("ファイル権限が必要です");
}
const requests = new Map();
export async function requestInternet() {
  const permission = "plugin.permission.INTERNET";
  return (
    (await PluginManager.hasPermission(permission)) === 1 ||
    (await PluginManager.requestPermission(permission)) > 0
  );
}
export function permission(kind) {
  if (!requests.has(kind)) {
    requests.set(
      kind,
      requestFilePermission(kind).finally(() => requests.delete(kind)),
    );
  }
  return requests.get(kind);
}
export function observeHostReturn(onReturn) {
  let stopped = false;
  return PluginManager.registerPluginLifeListener({
    onMsg(message) {
      if (message.state === 3) stopped = true;
      if (message.state === 2 && stopped) {
        stopped = false;
        onReturn();
      }
    },
  });
}
export function pickICS() {
  return pickFile("ics", "ローカルICSを選択", "登録");
}
export async function pickSubscriptionText() {
  const source = await pickFile("txt", "購読URLのテキストを選択", "読み込む");
  return source ? files.readSubscriptionText(source) : null;
}
// Issue #17: see filePicker.js (the picker above a floating-tab view, giving up a
// pick that does not answer, one picker at a time).
export { abandonPick };
async function pickFile(suffix, title, rightButtonText) {
  const result = await selectFile(
    {
      selectType: 0,
      maxNum: 1,
      title,
      rightButtonText,
      suffixList: [suffix],
      needSelectFolder: "/storage/emulated/0",
    },
    () => permission("READ"),
  );
  const item = Array.isArray(result) ? result[0] : result;
  return typeof item === "string"
    ? item
    : item?.path || item?.uri || item?.filePath;
}
function checked(response, message) {
  if (
    !response?.success ||
    response.result == null ||
    response.result === false
  )
    throw Error(message);
  return response.result;
}
export async function inspect(day) {
  await permission("READ");
  return files.inspect(day);
}
// Keep diagnostic fields closed: SDK messages, paths and event text can contain private data.
function diagnostic(state, detail) {
  const error = Error(
    [
      "手帳 1.1.4",
      state.api,
      "種類 " + state.kind,
      "予定要素 " + (state.total ?? "未確定"),
      "実測増分 " + (state.actual ?? "不明"),
      "処理済み " + state.accepted,
      detail,
    ].join(" ｜ "),
  );
  error.plannerDetail = detail;
  return error;
}
// Wraps SDK calls: records the API actually called, retries read-only calls
// while the handwriting app is unavailable, and marks such failures so the
// whole attempt can restart from a fresh copy. Writes are never repeated.
function caller(state, measure, retries) {
  return async function call(api, task, read = false, message) {
    state.api = api;
    const response = await measure(api, () =>
      read ? readWithRetry(task, retries) : task(),
    );
    if (failed(response)) {
      const result = response?.result;
      const shape =
        result == null
          ? String(result)
          : typeof result === "boolean"
            ? String(result)
            : typeof result;
      const code = sdkCode(response);
      const error = diagnostic(
        state,
        (message ? message + " " : "") +
          "API失敗 code=" + safeCode(code) + " result=" + shape,
      );
      error.sdkCode = code;
      error.transient =
        code === HANDWRITING_APP_NO_START || PERMISSION_LOST.includes(code);
      throw error;
    }
    return response.result;
  };
}
function safeCode(code) {
  return Number.isSafeInteger(code) ||
    ["CHECK", "BEGIN", "PUBLISH", "TEMP", "TEMPLATE", "TEMPLATE_PURGE"].includes(code)
    ? code
    : "不明";
}
export async function openBandTest() {
  const example = (title, minute) => ({
    title,
    start: new Date(2027, 0, 1, 10, minute).getTime(),
    end: new Date(2027, 0, 1, 11).getTime(),
    allDay: false,
  });
  const path = await create(
    "2027-01-01",
    [example("紙工作", 0), example("配色", 30)],
    [6, 24],
    { testBands: true },
  );
  await open(path);
}
export async function create(day, rows, range, info) {
  const awake = await holdAwake();
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        return await createOnce(day, rows, range, info, attempt);
      } catch (error) {
        // Only an unavailable handwriting app or an expired permission before
        // publication restarts; the failed stage was never published and is
        // discarded. createOnce asks for the permissions again.
        if (error?.transient !== true || attempt >= ATTEMPTS) {
          // Issue #8 (approved 2026-12-05): an SDK constraint, not a fault to diagnose.
          if (error?.editorRequired === true)
            throw Object.assign(Error(EDITOR_REQUIRED), { plannerDetail: true, editorRequired: true });
          throw error;
        }
        await pause(RESTART_WAIT);
      }
    }
  } finally {
    releaseAwake(awake);
  }
}
export const EDITOR_REQUIRED = "ノートの新規作成は、ノート編集画面から行ってください。";
async function createOnce(day, rows, range, info, attempt) {
  const started = Date.now();
  const timing = globalThis.plannerScheduleTiming;
  const timings = { attempt };
  const retries = { count: 0 };
  async function measure(name, task) {
    if (!timing) return task();
    const start = Date.now();
    try {
      return await task();
    } finally {
      timings[name] = (timings[name] ?? 0) + Date.now() - start;
    }
  }
  const state = { api: "permission.WRITE", kind: "ノート", accepted: 0 };
  const key = info?.testBands ? "band-test-015" : info?.monthKey || day;
  let stage,
    baseline,
    pending,
    transient = false,
    page = 0;
  const call = caller(state, measure, retries);
  try {
    await measure("writePermission", () => permission("WRITE"));
    const temporaryBackgrounds = files.temporaryBackgrounds === true;
    // The element checks read the stage; a restart may follow an expired grant.
    if (temporaryBackgrounds || attempt > 1) {
      state.api = "permission.READ";
      await measure("readPermission", () => permission("READ"));
    }
    state.api = "PlannerFiles.inspect";
    const record = await measure("inspect", () => files.inspect(key));
    if (record.exists) return record.path;
    // Work copies left by an earlier failure or exit.
    await measure("cleanup", () => cleanupWork(timings));
    state.api = "PlannerFiles.begin";
    stage = await measure("stage", () => files.begin(key));
    state.kind = "背景PNG";
    state.api = "PlannerFiles.paperTemplate";
    const iconPaths = new Map();
    const papers = info?.pages || [info?.monthPaper];
    const manifest = {
      version: VERSION,
      paperVersion: PAPER_VERSION,
      layer: LAYER,
      day,
      range,
      kind: info?.pages ? "week" : info?.monthPaper ? "month" : "day",
      pages: [],
    };
    const input =
      info?.scheduleEntries || manifest.kind === "day"
        ? scheduleInput(
            manifest,
            info?.scheduleEntries ?? (() => rows),
            info?.empty,
          )
        : null;
    const hashes = input ? await measure("hash", () => files.scheduleHashes(input.pages)) : [];
    // Issue #6: the page data last drawn, so an open-note update can redraw it on failure.
    if (input) manifest.applied = input.pages;
    for (page = 0; page < papers.length; page++) {
      baseline = undefined;
      state.actual = undefined;
      state.accepted = 0;
      state.kind = page + 1 + "ページ目の背景PNG";
      state.api = "PlannerFiles.paperTemplate";
      const month = papers[page];
      const rules = month
        ? month.lines
        : sheet(day, [], 1404, 1872, range, info)
            .filter((item) => item.points)
            .map(({ points: [a, b], color, weight }) => [
              a.x,
              a.y,
              b.x,
              b.y,
              color,
              weight,
            ]);
      const paperHeader = month
          ? month.header
          : {
              ...header(day, info?.holidays !== false),
              solarIcons: solarIcons(day, range),
              shades: dailyShades(day, range, info),
              axisCaptions: sheet(day, [], 1404, 1872, range, info)
                .filter(({ background }) => background)
                .map(({ text, box, font }) => [
                  text,
                  box.left + 14,
                  box.top + font,
                  font,
                ]),
            };
      const template = await measure("paperTemplate", () =>
        temporaryBackgrounds
          ? files.stageBackground(key, stage, rules, paperHeader)
          : files.paperTemplate(rules, paperHeader),
      );
      if (page === 0) {
        await call("PluginFileAPI.createNote", () =>
          PluginFileAPI.createNote({
            notePath: stage,
            template,
            mode: 0,
            isPortrait: true,
          }),
        );
      } else {
        await call("PluginFileAPI.insertNotePage", () =>
          PluginFileAPI.insertNotePage({ notePath: stage, page, template }),
        );
      }
      const { width, height } = await call("PluginFileAPI.getPageSize", () =>
        PluginFileAPI.getPageSize(stage, page), true,
      );
      if (!(width > 0 && height > 0)) throw diagnostic(state, "紙面寸法が不正");
      await call("PluginFileAPI.insertLayer", () =>
        PluginFileAPI.insertLayer(stage, page, {
          layerId: LAYER,
          name: LAYER_NAME,
          isVisible: true,
          isCurrentLayer: false,
        }),
      );
      let layers = await call("PluginFileAPI.getLayers", () =>
        PluginFileAPI.getLayers(stage, page), true,
      );
      if (
        !layers.some((layer) => layer.layerId === 0 && layer.isCurrentLayer)
      ) {
        await call("PluginFileAPI.modifyLayers", () =>
          PluginFileAPI.modifyLayers(
            stage,
            page,
            layers
              .filter((layer) => layer.layerId >= 0)
              .map((layer) => ({
                ...layer,
                isCurrentLayer: layer.layerId === 0,
              })),
          ),
        );
        layers = await call("PluginFileAPI.getLayers", () =>
          PluginFileAPI.getLayers(stage, page), true,
        );
      }
      if (!layers.some((layer) => layer.layerId === 0 && layer.isCurrentLayer))
        throw diagnostic(state, "主レイヤーを確認できません");
      const front = layers
        .filter((layer) => layer.layerId >= 0)
        .map((layer) => layer.layerId);
      if (front.length !== 2 || !front.includes(LAYER))
        throw diagnostic(state, "予定レイヤーを確認できません");
      if (front[0] !== 0) {
        await call("PluginFileAPI.sortLayers", () =>
          PluginFileAPI.sortLayers(stage, page, [0, LAYER]),
        );
      }
      const daily = month ? null : sheet(day, rows, width, height, range, info);
      baseline = await call("PluginFileAPI.getElementCounts", () =>
        PluginFileAPI.getElementCounts(stage, page), true,
      );
      await drawSchedule(
        stage,
        page,
        width,
        height,
        month,
        daily,
        state,
        call,
        iconPaths,
      );
      manifest.pages.push({
        width,
        height,
        template: await measure("templateCheck", () => templateKey(stage, page, call)),
        hash: hashes[page] ?? null,
      });
      const after = await call("PluginFileAPI.getElementCounts", () =>
        PluginFileAPI.getElementCounts(stage, page), true,
      );
      state.actual = after - baseline;
      if (state.actual !== state.total)
        throw diagnostic(state, "描画件数不一致");
    }
    if (info?.pages) {
      const count = await call("PluginFileAPI.getNoteTotalPageNum", () =>
        PluginFileAPI.getNoteTotalPageNum(stage), true,
      );
      if (count !== papers.length) throw diagnostic(state, "ページ数不一致");
    }
    state.api = "PlannerFiles.publish";
    if (!(await measure("publish", () => files.publishScheduled(key, stage, JSON.stringify(manifest)))))
      throw diagnostic(
        state,
        "正規名が存在します。作成状況を再確認してください",
      );
    if (temporaryBackgrounds) {
      async function verifyPublishedBackgrounds() {
        const count = await call("PluginFileAPI.getNoteTotalPageNum", () =>
          PluginFileAPI.getNoteTotalPageNum(record.path), true,
        );
        if (count !== manifest.pages.length) throw Error("ページ数不一致");
        for (const [index, pageInfo] of manifest.pages.entries()) {
          if ((await templateKey(record.path, index, call)) !== pageInfo.template)
            throw Error("背景識別値不一致");
        }
      }
      let retreatStarted = false;
      try {
        const verifying = Date.now();
        await verifyPublishedBackgrounds();
        globalThis.plannerScheduleTiming?.({ backgroundBeforeRetreat: Date.now() - verifying });
        retreatStarted = true;
        const moving = Date.now();
        await files.moveBackgrounds(key, stage, false);
        globalThis.plannerScheduleTiming?.({ backgroundRetreat: Date.now() - moving });
        const rechecking = Date.now();
        await verifyPublishedBackgrounds();
        globalThis.plannerScheduleTiming?.({ backgroundAfterRetreat: Date.now() - rechecking });
        if (files.purgeBackgrounds === true) {
          const purging = Date.now();
          await files.purgeVerifiedBackgrounds(key, stage, manifest.pages.length);
          globalThis.plannerScheduleTiming?.({ backgroundPurge: Date.now() - purging });
        }
      } catch (error) {
        globalThis.plannerScheduleTiming?.({ purgeError: safeCode(error?.code) });
        if (retreatStarted) {
          try {
            await files.moveBackgrounds(key, stage, true);
          } catch {
            console.warn("Planner: 背景PNGの復元に失敗しました。案Cの専用領域を確認してください");
          }
        }
        console.warn("Planner: 背景PNGの退避確認を完了できませんでした");
      }
    }
    return record.path;
  } catch (e) {
    if (stage && Number.isInteger(baseline) && state.actual == null) {
      try {
        const r = await PluginFileAPI.getElementCounts(stage, page);
        if (r?.success && Number.isInteger(r.result))
          state.actual = r.result - baseline;
      } catch {}
    }
    pending = e?.plannerDetail || "例外 code=" + safeCode(e?.code);
    transient = e?.transient === true;
    const error = diagnostic(state, pending);
    error.transient = transient;
    // Issue #8: the host refuses to create a note unless the note editor is in front.
    error.editorRequired =
      state.api === "PluginFileAPI.createNote" && OPEN_FALLBACK.includes(e?.sdkCode);
    throw error;
  } finally {
    try {
      // The native side deletes an unpublished stage, or keeps it in its
      // work-file ledger until a later sweep can delete it.
      if (stage)
        await measure("cleanup", () =>
          discardWork(() => files.discard(key, stage), timings),
        );
    } finally {
      if (retries.count) timings.sdkRetries = retries.count;
      timing?.({
        ...timings,
        generation: Date.now() - started,
        failed: Boolean(pending),
        transient,
      });
    }
  }
}

async function drawSchedule(
  stage,
  page,
  width,
  height,
  month,
  daily,
  state,
  call,
  iconPaths,
  replace,
) {
  state.kind = "TextBox";
  let layout;
  if (month) {
    const sx = width / 1404,
      sy = height / 1872;
    layout = month.labels.map(({ box, font, text, icon }) => ({
      text,
      icon,
      fit: true,
      font: Math.round(font * sx),
      box: {
        left: Math.round(box.left * sx),
        right: Math.round(box.right * sx),
        top: Math.round(box.top * sy),
        bottom: Math.round(box.bottom * sy),
      },
    }));
    for (const { band } of month.bands || [])
      layout.push({
        band: band.map(({ x, y }) => ({
          x: Math.round(x * sx),
          y: Math.round(y * sy),
        })),
      });
  } else layout = daily.filter((item) => !item.background);
  const labels = layout.filter((item) => item.box);
  const bands = layout.filter((item) => item.band);
  const pictures = [];
  const groups = new Map();
  const iconSize = Math.round((19 * width) / 1404);
  const iconGap = Math.round((4 * width) / 1404);
  // Nomad draws TextBox glyphs inside the SDK rectangle. Account for
  // that inset in the picture only, keeping the title anchor stable.
  const iconInset = Math.round((14 * width) / 1404);
  for (const label of labels) {
    if (label.icon && Object.hasOwn(sourceIcons, label.icon)) {
      const { box } = label;
      const top = box.top + Math.round((box.bottom - box.top - iconSize) / 2);
      pictures.push({
        icon: label.icon,
        box: {
          left: box.left + iconInset,
          top,
          right: box.left + iconInset + iconSize,
          bottom: top + iconSize,
        },
      });
      box.left += iconSize + iconGap;
    }
    if (label.fit) {
      const key = label.box.right - label.box.left + ":" + label.font;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(label);
    }
  }
  state.api = "PlannerFiles.fitMonthTitles";
  for (const group of groups.values()) {
    const { box, font } = group[0];
    const fitted = await files.fitMonthTitles(
      group.map(({ text }) => text.replace(/[\r\n]+/g, " ").trim() || "件名なし"),
      Math.max(
        1,
        box.right -
          box.left -
          Math.round(((month?.titleInset ?? (month ? 32 : 40)) * width) / 1404),
      ),
      font,
    );
    group.forEach((label, index) => {
      label.text = fitted[index];
    });
  }
  const plans = [];
  for (const label of labels)
    plans.push([
      Element.TYPE_TEXT,
      {
        textBox: Object.assign(new TextBox(), {
          textContentFull: label.text,
          textRect: label.box,
          fontSize: label.font,
          textBold: label.bold ? 1 : 0,
        }),
      },
    ]);
  for (const { icon, box } of pictures) {
    state.api = "PlannerFiles.paperIcon";
    if (!iconPaths.has(icon))
      iconPaths.set(
        icon,
        await files.paperIcon(icon, sourceIcons[icon].split(",")[1]),
      );
    plans.push([
      Element.TYPE_PICTURE,
      { picture: { picturePath: iconPaths.get(icon), rect: box } },
    ]);
  }
  for (const { band } of bands)
    plans.push([
      Element.TYPE_GEO,
      {
        thickness: 400,
        geometry: Object.assign(new Geometry(), {
          type: Geometry.TYPE_STRAIGHT_LINE,
          penType: 10,
          penWidth: 400,
          penColor: 0,
          points: band,
        }),
      },
    ]);
  state.total = plans.length;
  // Issue #7 (approved 2026-12-05): one insertElements call per page. Each
  // call costs time in proportion to the elements already on the page and
  // grows the note, so batching only added repeated work.
  // Issue #6: an open note gets its schedule layer replaced in one in-note call.
  if (!plans.length) {
    if (replace) await replace([]);
    return;
  }
  globalThis.plannerScheduleTiming?.({
    insertCalls: 1,
    createCalls: plans.length,
  });
  const elements = [];
  try {
    for (const [type, data] of plans) {
      state.kind =
        type === Element.TYPE_TEXT
          ? "TextBox"
          : type === Element.TYPE_PICTURE
            ? "取得元 Picture"
            : "予定帯 Geometry";
      const element = await call("PluginCommAPI.createElement", () =>
        PluginCommAPI.createElement(type),
      );
      elements.push(element);
      Object.assign(element, data, { pageNum: page, layerNum: LAYER });
    }
    // A write is never repeated here: whether it landed is unknown after a
    // failure, so the caller discards the work copy instead.
    await (replace
      ? replace(elements)
      : call("PluginFileAPI.insertElements", () =>
          PluginFileAPI.insertElements(stage, page, elements),
        ));
    state.accepted += elements.length;
  } finally {
    for (const e of elements) PluginCommAPI.recycleElement(e.uuid);
  }
}

// Issue #8 (approved 2026-12-05, option A). The host refuses openFile unless the
// plugin is shown over the note editor: 102 API_NOT_APPLY_APP (home screen and
// other apps), 118 HANDWRITING_APP_NO_START (file screen). Only then the note is
// handed to the standard file screen, which lists just this note (one more tap).
const API_NOT_APPLY_APP = 102;
const OPEN_FALLBACK = [API_NOT_APPLY_APP, HANDWRITING_APP_NO_START];
export const OPEN_WAIT = 3000;
export const SHOWN_WAIT = 1500;
const TIMEOUT = Symbol("timeout");
// A late answer is not cancelled by the SDK; the caller decides what is safe.
function within(promise, ms) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
// Issue #18: openFile replaces the shown note without the note app's own save (the
// plugin menu saves when it opens the view, a floating tab tap does not). Edits made
// since the last save then come back from the recovery copy only, and a lasso move
// was lost there (device test 2026-12-06). So the shown note is saved first, with the
// public SDK call.
// Review of #18 (approved 2026-12-06): a failed, throwing or unanswered save stops
// the switch (the caller tells the user, who may press again); the save is skipped
// only when the host confirms that no note is in the note editor.
export const SAVE_FAILED = "ノートを保存できなかったため、切り替えを中止しました。もう一度押してください。";
// "none": the host confirms no note in the editor (no current file, or the editor
// itself answers 102 / 118 for its page, as isOpen reads it). "shown": a note is in
// the editor. "unknown": no clear answer; the note is then saved.
async function editorNote() {
  try {
    const current = await within(PluginCommAPI.getCurrentFilePath(), SHOWN_WAIT);
    if (current === TIMEOUT || current?.success !== true) return "unknown";
    if (current.result == null || current.result === "") return "none";
    if (typeof current.result !== "string") return "unknown";
    const page = await within(PluginCommAPI.getCurrentPageNum(), SHOWN_WAIT);
    if (page === TIMEOUT) return "unknown";
    if (page?.success === true) return "shown";
    return OPEN_FALLBACK.includes(sdkCode(page)) ? "none" : "unknown";
  } catch {
    return "unknown";
  }
}
// Answers true when the switch may go on: saved, or no note to save. Never throws.
export async function saveShownNote() {
  const state = await editorNote();
  let outcome = "skipped";
  if (state !== "none") {
    let reply;
    try {
      reply = await within(PluginNoteAPI.saveCurrentNote(), OPEN_WAIT);
    } catch {
      reply = null;
    }
    // A late answer after TIMEOUT changes nothing: the switch is already stopped.
    outcome = reply === TIMEOUT ? "timeout" : failed(reply) ? "failed " + (sdkCode(reply) ?? "") : "ok";
  }
  // The log names only the outcome (no path or note name).
  console.info?.("Techo: 切替前の保存 " + outcome);
  return outcome === "ok" || outcome === "skipped";
}
// "opened": the note app shows the note. "fileList": the standard file screen
// lists it. Throws (with plannerDetail) when nothing was shown; saveFailed when the
// shown note could not be saved (Issue #18), and then nothing is opened.
export async function open(path) {
  if (!(await saveShownNote()))
    throw Object.assign(Error(SAVE_FAILED), { plannerDetail: true, saveFailed: true });
  const reply = await within(PluginFileAPI.openFile(path, 0), OPEN_WAIT);
  if (reply === TIMEOUT)
    // openFile may still open the note later: never start a second screen change.
    throw Object.assign(
      Error("ノートの表示に時間がかかっています。開かない場合はもう一度押してください。"),
      { plannerDetail: true, openTimeout: true },
    );
  if (!OPEN_FALLBACK.includes(sdkCode(reply))) {
    checked(reply, "標準ノートを開けません");
    return "opened";
  }
  let launched;
  try {
    launched = await within(FileUtils.openFilePath(path), OPEN_WAIT);
  } catch {
    launched = false;
  }
  if (launched !== true)
    throw Object.assign(
      Error("ノートもファイル画面も開けませんでした。もう一度押してください。"),
      { plannerDetail: true },
    );
  return "fileList";
}
// Issue #15: openFile straight from a floating tab tap (no plugin view). "opened",
// "refused" (102 / 118 or another error: nothing was shown, the navigator path may
// take over) or "pending" (no answer in time: it may still open, so nothing else must).
// Issue #18: "unsaved" when the shown note could not be saved; nothing was opened.
export async function openDirect(path) {
  if (!(await saveShownNote())) return "unsaved";
  let reply;
  try {
    reply = await within(PluginFileAPI.openFile(path, 0), OPEN_WAIT);
  } catch {
    return "refused";
  }
  if (reply === TIMEOUT) return "pending";
  return failed(reply) ? "refused" : "opened";
}
// Issue #10: the note is already shown in the note app; return to it instead of
// opening it again (which would also move it to the first page).
// Issue #8: the host may not answer over non-note screens; treat that as not shown.
// The note app also reports its last file while its editor is not in front (file
// screen), so the note counts as shown only if the editor answers for its page.
export async function isOpen(path) {
  const current = await within(currentScheduledPath(), SHOWN_WAIT);
  if (current === TIMEOUT || !current || current !== path) return false;
  const page = await within(PluginCommAPI.getCurrentPageNum(), SHOWN_WAIT);
  return page !== TIMEOUT && page?.success === true;
}
// v1.1.0: rename Note/Planner to Note/Techo once (native moveNoteRoot), when the
// navigator opens (the plugin view is shown, so host answers and timers are live).
// Never while the note app holds a note of the old folder, and never by asking for a
// permission: postponed, it is tried again at the next navigator. Answers the native
// result, or "later".
let rootMove = null;
let rootMoveResult = null;
// The settings show why the folder is still Note/Planner ("later", "pending", "conflict").
export const lastRootMove = () => rootMoveResult;
export function moveNoteRoot() {
  if (!rootMove) rootMove = (async () => {
    // The log names only the outcome (no path or note name).
    const answer = (result, reason = "") => {
      console.info?.("Techo: 保存先の移行 " + result + (reason && " (" + reason + ")"));
      rootMoveResult = result;
      return result;
    };
    try {
      for (const kind of ["READ", "WRITE"])
        if ((await PluginManager.hasPermission("plugin.permission.FILE:" + kind)) !== 1)
          return answer("later", "permission");
      const root = await files.noteRootName();
      if (!/^Note\/Planner(-Lab-[a-z]+)?$/.test(root)) return "techo";
      // The note app keeps its note by path, also while another screen is in front:
      // moved under it, the note shows "ノートが見つかりません" (device test 2026-12-05).
      // So any note of the old folder in the note app, or no clear answer, postpones.
      const current = await within(currentScheduledPath(), SHOWN_WAIT);
      if (current === TIMEOUT) return answer("later", "no answer");
      if (current && current.includes("/" + root + "/")) return answer("later", "note open");
      return answer(await files.moveNoteRoot());
    } catch {
      return answer("later", "error");
    } finally {
      rootMove = null;
    }
  })();
  return rootMove;
}
export async function showOpenNote() {
  await PluginManager.closePluginView();
}

async function templateKey(path, page, call) {
  const info = await call(
    "PluginFileAPI.getNotePageTemplate",
    () => PluginFileAPI.getNotePageTemplate(path, page),
    true,
    "背景を確認できません",
  );
  if (!info.name && !info.md5) throw Error("背景の識別情報を取得できません");
  return JSON.stringify([info.name, info.md5]);
}

export async function currentScheduledPath() {
  const reply = await PluginCommAPI.getCurrentFilePath();
  if (
    !reply?.success ||
    (reply.result != null && typeof reply.result !== "string")
  )
    throw Error("開いているノートを確認できません");
  return reply.result;
}

async function requireClosed(path) {
  const current = await currentScheduledPath();
  if (current && current.split("/").pop() === path.split("/").pop())
    throw Error("標準ノートを閉じてから予定を更新してください");
}

const updating = new Set();
export async function updateSchedule(key, path, entries, empty, force = false) {
  if (updating.has(key)) throw Error("予定を更新中です");
  updating.add(key);
  let phase = "変更判定";
  const start = Date.now();
  const timings = {};
  const retries = { count: 0 };
  let last = start;
  let awake = false;
  const mark = (name) => {
    const now = Date.now();
    timings[name] = (timings[name] ?? 0) + now - last;
    last = now;
  };
  try {
    const json = await files.loadSchedule(key);
    if (!json) return "legacy";
    const manifest = JSON.parse(json);
    if (
      manifest.version !== VERSION ||
      manifest.paperVersion !== PAPER_VERSION ||
      manifest.layer !== LAYER ||
      manifest.pages.length !== (manifest.kind === "week" ? 2 : 1) ||
      manifest.pages.some(({ hash }) => !hash)
    )
      return "legacy";
    mark("metadata");
    const input = scheduleInput(manifest, entries, empty);
    mark("entries");
    const hashes = await files.scheduleHashes(input.pages);
    mark("hash");
    const changed = manifest.pages.flatMap((page, i) =>
      force || page.hash !== hashes[i] ? [i] : [],
    );
    if (!changed.length) return "unchanged";
    // Issue #6 (A1): an open target note is updated in place, never replaced.
    const opened = await currentScheduledPath();
    if (opened && opened.split("/").pop() === path.split("/").pop()) {
      awake = await holdAwake();
      await updateOpenNote(key, opened, json, manifest, changed, hashes, input, empty, retries, (value) => {
        phase = value;
      }, mark);
      return "updated";
    }
    phase = "作業用ノート";
    await permission("WRITE");
    // Work copies left by an earlier failure or exit.
    await cleanupWork(timings);
    awake = await holdAwake();
    for (let attempt = 1; ; attempt++) {
      timings.attempt = attempt;
      const draft = JSON.parse(json);
      let stage;
      try {
        phase = "作業用ノート";
        if (attempt > 1) {
          // A one-time grant may have expired while the Nomad slept.
          await permission("READ");
          await permission("WRITE");
        }
        await requireClosed(path);
        // Every attempt copies the canonical note afresh; finishScheduleUpdate
        // publishes only if the canonical note still has this digest.
        const work = await files.beginScheduleUpdate(key);
        stage = work.stage;
        mark("copy");
        await drawUpdate(stage, draft, changed, hashes, input, empty, retries, (value) => {
          phase = value;
        }, mark);
        draft.applied = input.pages;
        await requireClosed(path);
        phase = "更新確定";
        await files.finishScheduleUpdate(
          key,
          stage,
          work.digest,
          JSON.stringify(draft),
        );
        mark("commit");
        return "updated";
      } catch (error) {
        // Restart only while the handwriting app was unavailable, from a new
        // copy of the unchanged original. The failed copy is discarded.
        if (error?.transient !== true || attempt >= ATTEMPTS) throw error;
        timings.restarted = (timings.restarted ?? 0) + 1;
        if (stage) {
          await discardWork(() => files.discardScheduleUpdate(key, stage), timings);
          stage = undefined;
        }
        await pause(RESTART_WAIT);
      } finally {
        if (stage)
          await discardWork(() => files.discardScheduleUpdate(key, stage), timings);
      }
    }
  } catch (error) {
    throw Object.assign(Error(error?.message), {
      schedulePhase: phase,
      transient: error?.transient === true,
      // Issue #6: an open note whose schedule could not be put back needs an update.
      needsUpdate: error?.needsUpdate === true,
      restored: error?.restored === true,
    });
  } finally {
    releaseAwake(awake);
    updating.delete(key);
    if (retries.count) timings.sdkRetries = retries.count;
    if (globalThis.plannerScheduleTiming)
      globalThis.plannerScheduleTiming(timings, Date.now() - start);
  }
}

// Redraws the changed pages of one work copy and checks every page it wrote.
async function drawUpdate(stage, manifest, changed, hashes, input, empty, retries, setPhase, mark) {
  const state = { accepted: 0, api: "", kind: "ノート" };
  const call = caller(state, (_name, task) => task(), retries);
  const icons = new Map();
  const pageCount = await call(
    "PluginFileAPI.getNoteTotalPageNum",
    () => PluginFileAPI.getNoteTotalPageNum(stage),
    true,
    "ページ数を確認できません",
  );
  if (pageCount < manifest.pages.length)
    throw Error("ノートのページ構成が変わっています");
  for (const page of changed) {
    setPhase("照合");
    state.kind = page + 1 + "ページ目";
    const previous = manifest.pages[page];
    const layers = await call(
      "PluginFileAPI.getLayers",
      () => PluginFileAPI.getLayers(stage, page),
      true,
      "予定レイヤーを確認できません",
    );
    if (
      !layers.some(
        (layer) => layer.layerId === LAYER && layer.name === LAYER_NAME,
      )
    )
      throw Error("予定レイヤーが削除または改名されています");
    const dimensions = await call(
      "PluginFileAPI.getPageSize",
      () => PluginFileAPI.getPageSize(stage, page),
      true,
      "紙面寸法を確認できません",
    );
    if (
      dimensions.width !== previous.width ||
      dimensions.height !== previous.height
    )
      throw Error("紙面寸法が変わっています");
    if ((await templateKey(stage, page, call)) !== previous.template)
      throw Error("背景やページ順序が変わっています");
    const daily = manifest.kind === "day";
    const layout = scheduledLayout(manifest, page, input.entries, empty);
    mark("layoutAndPageChecks");
    setPhase("旧予定の削除");
    await call(
      "PluginFileAPI.clearLayerElements",
      () => PluginFileAPI.clearLayerElements(stage, page, LAYER),
      false,
      "旧予定を消去できません",
    );
    const baseline = await call(
      "PluginFileAPI.getElementCounts",
      () => PluginFileAPI.getElementCounts(stage, page),
      true,
      "予定の描画件数を取得できません",
    );
    setPhase("再描画");
    await drawSchedule(
      stage,
      page,
      previous.width,
      previous.height,
      daily ? null : layout,
      daily ? layout : null,
      state,
      call,
      icons,
    );
    setPhase("書き込み結果の照合");
    const count = await call(
      "PluginFileAPI.getElementCounts",
      () => PluginFileAPI.getElementCounts(stage, page),
      true,
      "予定の描画件数を取得できません",
    );
    if (count - baseline !== state.total)
      throw Error("予定の描画件数が一致しません");
    manifest.pages[page] = { ...previous, hash: hashes[page] };
    mark("sdkDraw");
  }
  const pages = await call(
    "PluginFileAPI.getNoteTotalPageNum",
    () => PluginFileAPI.getNoteTotalPageNum(stage),
    true,
    "ページ数を確認できません",
  );
  if (pages !== pageCount) throw Error("ページ数が変わりました");
}

// Issue #6 (A1, approved 2026-12-05): the target note is open in the note app.
// Each changed page's schedule layer is replaced by one in-note call
// (batchUpdatePageElements), which the note app applies and shows at once; no file
// is replaced, so no reload dialog appears and handwriting layers are not touched.
// If any step fails, every page already touched is redrawn from the schedule last
// applied (manifest.applied, kept on the device only), and the metadata stays as it
// was. Only a fully verified update stores new metadata.
async function updateOpenNote(key, opened, json, manifest, changed, hashes, input, empty, retries, setPhase, mark) {
  const state = { accepted: 0, api: "", kind: "開いているノート" };
  const call = caller(state, (_name, task) => task(), retries);
  // The note shown must still be this planner note, not a note of the same name elsewhere.
  async function sameNote() {
    const current = await currentScheduledPath();
    if (current !== opened || (await files.scheduleKeyForPath(current)) !== key)
      throw Error("開いているノートを予定の更新対象として確認できません。更新を中止しました");
  }
  setPhase("開いているノートの照合");
  await sameNote();
  const applied = manifest.applied;
  if (
    !Array.isArray(applied) ||
    applied.length !== manifest.pages.length ||
    applied.some((page) => typeof page !== "string") ||
    (await files.scheduleHashes(applied)).some((hash, i) => hash !== manifest.pages[i].hash)
  )
    throw Error("前回の予定データがないため、開いたままでは更新できません。ノートを閉じてから予定を更新してください");
  const previous = appliedInput(manifest, applied);
  await permission("READ");
  await permission("WRITE");
  // The SDK asks for the open note to be saved before its file is changed.
  await call("PluginNoteAPI.saveCurrentNote", () => PluginNoteAPI.saveCurrentNote(), false, "ノートを保存できません");
  mark("save");
  const daily = manifest.kind === "day";
  const icons = new Map();
  async function scheduleLayer(page) {
    const elements = await call(
      "PluginFileAPI.getElements",
      () => PluginFileAPI.getElements(page, opened),
      true,
      "予定を確認できません",
    );
    try {
      return elements
        .filter((element) => element.layerNum === LAYER)
        .map((element) => ({ num: element.numInPage, stroke: element.type === Element.TYPE_STROKE }));
    } finally {
      for (const element of elements) PluginCommAPI.recycleElement(element.uuid);
    }
  }
  // Replaces everything on the schedule layer of one page, as clearLayerElements does
  // for a closed note, and checks what the page holds afterwards.
  async function draw(page, entries, emptyText) {
    await sameNote();
    const { width, height } = manifest.pages[page];
    const nums = (await scheduleLayer(page)).map(({ num }) => num);
    const replace = (elements) =>
      elements.length
        ? call(
            "PluginCommAPI.batchUpdatePageElements",
            () => PluginCommAPI.batchUpdatePageElements(nums, elements, page, LAYER),
            false,
            "予定を差し替えられません",
          )
        : nums.length
          ? call(
              "PluginCommAPI.deletePageElements",
              () => PluginCommAPI.deletePageElements(nums, page, LAYER),
              false,
              "旧予定を消去できません",
            )
          : undefined;
    const layout = scheduledLayout(manifest, page, entries, emptyText);
    state.total = undefined;
    await drawSchedule(opened, page, width, height, daily ? null : layout, daily ? layout : null, state, call, icons, replace);
    const after = await scheduleLayer(page);
    state.actual = after.length;
    if (after.length !== state.total || after.some(({ stroke }) => stroke))
      throw diagnostic(state, "予定の描画件数が一致しません");
  }
  const touched = [];
  try {
    for (const page of changed) {
      setPhase("照合");
      state.kind = page + 1 + "ページ目";
      const previousPage = manifest.pages[page];
      const layers = await call("PluginFileAPI.getLayers", () => PluginFileAPI.getLayers(opened, page), true, "予定レイヤーを確認できません");
      if (!layers.some((layer) => layer.layerId === LAYER && layer.name === LAYER_NAME))
        throw Error("予定レイヤーが削除または改名されています");
      const dimensions = await call("PluginFileAPI.getPageSize", () => PluginFileAPI.getPageSize(opened, page), true, "紙面寸法を確認できません");
      if (dimensions.width !== previousPage.width || dimensions.height !== previousPage.height)
        throw Error("紙面寸法が変わっています");
      if ((await templateKey(opened, page, call)) !== previousPage.template)
        throw Error("背景やページ順序が変わっています");
    }
    mark("layoutAndPageChecks");
    for (const page of changed) {
      setPhase("再描画");
      state.kind = page + 1 + "ページ目";
      touched.push(page);
      await draw(page, input.entries, empty);
    }
    mark("sdkDraw");
    setPhase("更新確定");
    await sameNote();
    const next = JSON.parse(json);
    for (const page of changed) next.pages[page] = { ...next.pages[page], hash: hashes[page] };
    next.applied = input.pages;
    if ((await files.commitOpenScheduleUpdate(key, json, JSON.stringify(next))) !== true)
      throw Error("予定の管理情報を更新できません");
    mark("commit");
  } catch (error) {
    if (!touched.length) throw error;
    setPhase("旧予定への復旧");
    try {
      for (const page of touched) {
        state.kind = page + 1 + "ページ目の復旧";
        await draw(page, previous.entries, previous.empty);
      }
    } catch {
      throw Object.assign(
        Error("予定を更新できず、元の予定にも戻せませんでした。ノートを確認し、もう一度予定を更新してください"),
        { needsUpdate: true },
      );
    }
    mark("restore");
    throw Object.assign(Error("予定を更新できなかったため、元の予定に戻しました"), {
      restored: true,
      plannerDetail: error?.plannerDetail,
    });
  }
}
