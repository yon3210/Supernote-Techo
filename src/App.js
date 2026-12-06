import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AppState,
  Alert,
  SafeAreaView,
  ScrollView,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
} from "react-native";
import { caption, dateAt, dayKey, shift, timeLabel } from "./calendar";
import {
  abandonPick,
  files,
  inspect,
  permission,
  pickICS,
  pickSubscriptionText,
  create,
  open,
  openDirect,
  SAVE_FAILED,
  observeHostReturn,
  openBandTest,
  requestInternet,
  currentScheduledPath,
  updateSchedule,
  isOpen,
  showOpenNote,
  moveNoteRoot,
  lastRootMove,
} from "./device";
import { updateMark } from "./updateMark";
import { fetchNotice } from "./fetchNotice";
import {
  registeredCalendars,
  refreshCalendarGroups,
  readSubscriptionWithDeadline,
  calendarEntries,
  calendarEntriesByDay,
  isSubscriptionUrl,
  subscriptionUrlFromText,
} from "./calendarSources";
import { emptyLabel } from "./acquisition";
import { monthWeeks, shiftMonth, weekOf, weekNoteKey } from "./monthly";
import { monthOverflowDemo } from "./monthOverflowDemo";
import { monthPaper, monthNames } from "./monthPaper";
import { almanac } from "./almanac";
import { weekPaper } from "./weekPaper";
import { VERSION as SCHEDULE_VERSION, scheduleInput } from "./noteSchedule";
import { probeHttps } from "./subscriptionProbe";
import { defaultWorkHours, validWorkHours } from "./workHours";
import { ui } from "./design";
import { Navigator } from "./Navigator";
import { noteStatus } from "./noteStatus";
import { monthDays, noteKeys, sourceIcons } from "./navigatorModel";
import {
  closeTabLaunch,
  floatingTab,
  observeTabHidden,
  observeTabLaunch,
  pluginViewShown,
  setTabDirect,
} from "./floatingTab";
import { floatingStateSync, tabStates } from "./floatingStates";

const initial = {
  source: null,
  name: "ローカル",
  data: null,
  lastSuccess: null,
  range: [6, 24],
  coverage: null,
  shadeNonWorking: true,
  workHours: defaultWorkHours,
};
let returnMonthly = false,
  returnWeekly = false;
let returnDay = null,
  returnNoteKey = null,
  navigatorReturnDay = null,
  refreshTask = null,
  noteBusy = false;
const subscribers = new Set();
let cache = initial,
  status = "未取得";
let saveFailed = false;
// Issue #9: per calendar, the last fetch result and whether it was saved.
let fetchRun = null;
function notify() {
  for (const listener of subscribers) listener();
}
const navigatorStatus = noteStatus(inspect, notify);
async function persist(next) {
  await files.save(JSON.stringify(next));
  cache = next;
  notify();
}
function refresh() {
  const sources = registeredCalendars(cache);
  if (!sources.length) return Promise.resolve();
  if (refreshTask) return refreshTask;
  status = "取得中";
  saveFailed = false;
  const run = new Map();
  refreshTask = (async () => {
    try {
      let internetPermission;
      const results = await refreshCalendarGroups(sources, {
        readFile: async (path) => {
          await permission("READ");
          return files.readICS(path);
        },
        readSubscription: (url) => readSubscriptionWithDeadline(url, {
          networkAvailable: () => files.networkAvailable?.(),
          authorize: async () => {
            internetPermission ??= requestInternet().catch(() => false);
            if (!(await internetPermission))
              throw Object.assign(Error("通信権限が必要です"), {
                code: "ICS_PERMISSION",
              });
          },
          read: (source) => files.readSubscription(source),
        }),
        now: () => new Date().toISOString(),
      }, async (rows) => {
        for (const { id, status, diagnostic, kind } of rows)
          run.set(id, { status, diagnostic, kind, saved: false });
        const stored = [];
        const calendars = registeredCalendars(cache).map((calendar) => {
          const result = rows.find((row) =>
            row.id === calendar.id && row.source === calendar.source && row.kind === calendar.kind
          );
          if (!result) return calendar;
          stored.push(calendar.id);
          const { data, latestFeed, coverage, lastSuccess, status, diagnostic } = result;
          return { ...calendar, data, latestFeed, coverage, lastSuccess, status, diagnostic };
        });
        await persist({ ...cache, calendars });
        // Issue #9: a result counts as done only once it is saved for this calendar.
        for (const id of stored) run.get(id).saved = true;
      });
      const completed = results.flatMap((result) =>
        result.status === "fulfilled" ? result.value : []
      );
      saveFailed = results.some((result) => result.status === "rejected");
      const successes = completed.filter((calendar) => calendar.status === "取得成功").length;
      status = successes === sources.length ? "取得成功" :
        successes ? "一部取得失敗" : "取得失敗";
    } catch {
      status = "取得失敗";
    } finally {
      fetchRun = run;
      refreshTask = null;
      notify();
    }
  })();
  notify();
  return refreshTask;
}
function entries(date) {
  return calendarEntries(registeredCalendars(cache), date);
}
function noteEntries(date) {
  return calendarEntries(registeredCalendars(cache), date, true);
}
noteEntries.byDay = (days) => calendarEntriesByDay(registeredCalendars(cache), days);

function createPlannerNote(kind, day, key) {
  const range = cache.range;
  const holidays = cache.holidays !== false;
  const empty = emptyText(registeredCalendars(cache), day);
  const { shadeNonWorking, workHours } = cache;
  const workSettings = { shadeNonWorking, workHours };
  if (kind === "day") return create(day, noteEntries(day), range, { holidays, empty, ...workSettings });
  const { entries } = scheduleInput({ kind, day }, noteEntries);
  const options = { monthKey: key, scheduleEntries: entries };
  if (kind === "month") options.monthPaper = monthPaper(day, entries, holidays);
  else options.pages = [weekPaper(day, entries, false, holidays, workSettings), weekPaper(day, entries, true, holidays, workSettings)];
  return create(day, [], range, options);
}

export async function updateFromNoteMenu() {
  try {
    const path = await currentScheduledPath();
    const key = path && await files.scheduleKeyForPath(path);
    if (!key) throw Error("手帳ノートを開いてください");
    const saved = await files.loadSchedule(key);
    if (!saved || JSON.parse(saved).version !== SCHEDULE_VERSION) {
      Alert.alert("予定を更新", "旧形式のノートは閲覧・筆記できます。");
      return;
    }
    Alert.alert("予定を更新",
      "ノートを保存して閉じ、手帳の30／7／1を長押しして「予定を更新」を選んでください。再取得して予定を書き直します。予定（自動更新）に書いた内容は消去されます。");
  } catch {
    Alert.alert("予定を更新", "手帳ノートとファイル権限を確認してください。");
  }
}

// Issue #10: keys whose open-note update could not even be put back (#6
// needsUpdate). Kept on the device until a manual update succeeds.
async function markNeedsUpdate(key, value) {
  const current = cache.scheduleNeedsUpdate ?? {};
  if ((current[key] === true) === value) return;
  const next = { ...current };
  if (value) next[key] = true;
  else delete next[key];
  try {
    await persist({ ...cache, scheduleNeedsUpdate: next });
  } catch {
    console.warn("Planner: 要再更新の状態を保存できませんでした");
  }
}
// Issue #10: the update mark of a created note, from metadata and the fetched cache only.
async function scheduleUpdateMark(key, day) {
  const { metadata, pending } = await files.peekSchedule(key);
  const sources = registeredCalendars(cache);
  return updateMark({
    metadata,
    pending,
    flagged: cache.scheduleNeedsUpdate?.[key] === true,
    sources,
    entries: noteEntries,
    empty: emptyText(sources, day),
    hashes: (pages) => files.scheduleHashes(pages),
  });
}

// Issue #13: the floating tab's 30 / 7 / 1 show today's notes with the navigator's
// checks: existence (noteStatus) and the #10 update mark. Kept as is while a fetch
// runs, like the navigator.
let cacheLoaded = false;
async function ensureCache() {
  if (cacheLoaded) return;
  const saved = await files.load();
  if (cacheLoaded) return;
  cache = saved ? { ...initial, ...JSON.parse(saved) } : initial;
  cacheLoaded = true;
  notify();
}
async function floatingTabStates(day) {
  await ensureCache();
  if (refreshTask) return null;
  const flags = {},
    marks = {};
  for (const [kind, key] of Object.entries(noteKeys(day))) {
    flags[kind] = await navigatorStatus.check(key, true);
    if (flags[kind] !== true) continue;
    try {
      marks[kind] = await scheduleUpdateMark(key, day);
    } catch {
      marks[kind] = "update";
    }
  }
  return refreshTask ? null : tabStates(flags, marks);
}
// Issue #15: after a direct open, the tab states wait until the note is drawn.
const TAB_STATES_DELAY = 1500;
const floatingSync = floatingStateSync({
  today: () => dayKey(),
  enabled: () => floatingTab.enabled(),
  evaluate: floatingTabStates,
  push: (states) => floatingTab.setStates(states),
});
export function watchFloatingTabState() {
  // The tab is hidden under the plugin view; observeTabHidden catches up afterwards.
  subscribers.add(() => {
    if (!pluginViewShown()) void floatingSync.run();
  });
  observeTabHidden(() => void floatingSync.run());
  // Issue #13 review: a tap on 30 / 7 / 1 whose note is already shown in the note
  // editor changes nothing (isOpen, as #10). Issue #15: a created note is opened
  // straight from the tap, without the navigator, a calendar fetch or a schedule
  // update; the tab states are checked once afterwards.
  setTabDirect(async (kind, begin) => {
    const existing = await inspect(noteKeys(dayKey())[kind]);
    if (!existing.exists) return "missing";
    if (await isOpen(existing.path)) return "same";
    if (!begin()) return "expired";
    const shown = await openDirect(existing.path);
    if (shown === "opened") setTimeout(() => void floatingSync.run(), TAB_STATES_DELAY);
    return shown;
  });
  setInterval(() => void floatingSync.tick(), 60000);
  void floatingSync.run();
}

function emptyText(sources, day) {
  const visible = sources.filter((c) => c.visible !== false);
  if (visible.length === 1) return emptyLabel(visible[0], day);
  if (!visible.length)
    return sources.length ? "表示対象のカレンダーがありません" : "未取得";
  return visible.some((c) => c.data)
    ? "表示対象の取得データ内に予定なし"
    : "未取得";
}
function Button({ label, onPress, disabled }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[s.button, disabled && s.disabled]}
    >
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}
export default function App({ navigator = false } = {}) {
  const [confirmation, setConfirmation] = useState(null);
  const [day, setDay] = useState(() => returnDay || dayKey());
  const [field, setField] = useState(day);
  const [monthly, setMonthly] = useState(() => !returnDay || returnMonthly);
  const [weekly, setWeekly] = useState(() => !!returnDay && returnWeekly);
  const [settings, setSettings] = useState(false);
  const [tabEnabled, setTabEnabled] = useState(false);
  const [fromFloatingTab, setFromFloatingTab] = useState(false);
  // Issue #13: a 30 / 7 / 1 press waiting for the navigator to show today.
  const [tabRequest, setTabRequest] = useState(null);
  const [updatePrompt, setUpdatePrompt] = useState(null);
  const [tabPosition, setTabPosition] = useState(null);
  const [noteRoot, setNoteRoot] = useState("Note/Techo");
  const [probeResult, setProbeResult] = useState(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [editing, setEditing] = useState(null);
  const [sourceName, setSourceName] = useState("");
  const [confirmDay, setConfirmDay] = useState(null);
  const [start, setStart] = useState("6"),
    [end, setEnd] = useState("24");
  const [note, setNote] = useState(null),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [, redraw] = useState(0);
  const [revision, checkAgain] = useState(0);
  const active = useRef(true);
  const {
    calendars: savedCalendars,
    source,
    name,
    data,
    lastSuccess,
    coverage,
  } = cache;
  const sources = useMemo(
    () =>
      registeredCalendars({
        calendars: savedCalendars,
        source,
        name,
        data,
        lastSuccess,
        coverage,
      }),
    [savedCalendars, source, name, data, lastSuccess, coverage],
  );
  const navigatorEntries = useCallback(
    (dates, preview) =>
      calendarEntriesByDay(
        preview
          ? sources.map((calendar) =>
              calendar.id === preview.id && calendar.visible !== preview.visible
                ? { ...calendar, visible: preview.visible }
                : calendar,
            )
          : sources,
        dates,
      ),
    [sources],
  );
  const hasData = sources.some((c) => c.visible !== false && c.data);
  const rows = useMemo(() => {
    try {
      return { list: entries(day) };
    } catch {
      return {
        list: [],
        error:
          "この日の予定を展開できません。ICSの期間とタイムゾーンを確認してください。",
      };
    }
  }, [cache, day]);
  useEffect(() => {
    active.current = true;
    const changed = () => redraw((n) => n + 1);
    subscribers.add(changed);
    const resumed = returnDay !== null;
    returnDay = null;
    // Issue #15: a tab tap for a created note that falls back to the navigator does
    // not start a calendar fetch (request.fetch === false); set before init reads it.
    let tabNoFetch = false;
    async function init() {
      try {
        // v1.1.0: move Note/Planner to Note/Techo before any note is looked up.
        if (navigator) await moveNoteRoot();
        if (!resumed && !refreshTask) {
          const saved = await files.load();
          cache = saved ? { ...initial, ...JSON.parse(saved) } : initial;
          cacheLoaded = true;
          status = registeredCalendars(cache).some((c) => c.data)
            ? "取得済み"
            : "未取得";
          notify();
        }
        if (navigator && resumed && returnNoteKey) {
          void navigatorStatus.check(returnNoteKey, true);
          returnNoteKey = null;
        }
        if (active.current) setReady(true);
        if (!resumed && !tabNoFetch) await refresh();
      } catch {
        if (active.current) setNotice("端末内の設定を読み込めません");
      }
    }
    init();
    floatingTab
      .enabled()
      .then(setTabEnabled)
      .catch(() => {});
    Promise.resolve(floatingTab.position?.())
      .then((value) => value && setTabPosition(value))
      .catch(() => {});
    const stopObservingTab = observeTabLaunch((mounted, request) => {
      // Issue #13: 30 / 7 / 1 always mean today's notes.
      const shortcut = request && request.target !== "nav";
      const selected = shortcut ? dayKey() : navigatorReturnDay ?? dayKey();
      setUpdatePrompt(null);
      navigatorReturnDay = null;
      returnDay = null;
      setFromFloatingTab(true);
      setSettings(false);
      setConfirmation(null);
      setEditing(null);
      setConfirmDay(null);
      setMonthly(true);
      setWeekly(false);
      setDay(selected);
      setField(selected);
      // Issue #18: a direct tab tap stopped because the shown note was not saved.
      setNotice(request?.unsaved ? SAVE_FAILED : "");
      // Last: the request must not run before the tab launch is recorded above
      // (state updates from a native event are not batched on this renderer).
      setTabRequest(shortcut ? { ...request, day: selected } : null);
      tabNoFetch = request?.fetch === false;
      if (!mounted && !tabNoFetch) void refresh();
    });
    function foreground() {
      if (returnDay) {
        setMonthly(returnMonthly);
        setWeekly(returnWeekly);
        setDay(returnDay);
        setField(returnDay);
        returnDay = null;
      }
      if (navigator) {
        if (returnNoteKey) {
          void navigatorStatus.check(returnNoteKey, true);
          returnNoteKey = null;
        }
      } else {
        checkAgain((n) => n + 1);
      }
    }
    const hostListener = observeHostReturn(foreground);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") foreground();
    });
    return () => {
      active.current = false;
      stopObservingTab();
      sub.remove();
      hostListener.remove();
      subscribers.delete(changed);
    };
  }, []);
  const week = weekly ? weekOf(day) : null;
  const noteKey = week
    ? weekNoteKey(week)
    : monthly
      ? day.slice(0, 5) + "M" + day.slice(5, 7)
      : day;
  const [marked, setMarked] = useState({});
  useEffect(() => {
    setMarked({});
    if (navigator || !ready || (!monthly && !weekly)) return;
    let current = true;
    const keys = weekly
      ? weekOf(day).days
      : monthWeeks(day).flatMap((w) => [weekNoteKey(w), ...w.days]);
    async function loadMarks() {
      const found = {};
      for (const key of keys) {
        if (!current) return;
        try {
          found[key] = (await inspect(key)).exists;
        } catch {
          found[key] = null;
        }
      }
      if (current) setMarked(found);
    }
    loadMarks();
    return () => {
      current = false;
    };
  }, [noteKey, revision, ready, monthly, weekly]);
  useEffect(() => {
    if (navigator || !ready) return;
    let current = true;
    setNote(null);
    inspect(noteKey)
      .then((info) => {
        if (current) setNote({ ...info, day: noteKey });
      })
      .catch(() => {
        if (current)
          setNotice(
            "ノートの存在を確認できません。ファイル権限を確認してください。",
          );
      });
    return () => {
      current = false;
    };
  }, [noteKey, revision, ready]);
  const choose = useCallback((value) => {
    try {
      dateAt(value);
      setConfirmDay(null);
      setDay(value);
      setField(value);
      setNotice("");
    } catch (e) {
      setNotice(e.message);
    }
  }, []);
  async function act(confirmed = false) {
    if (noteBusy || note?.day !== noteKey) return;
    noteBusy = true;
    setBusy(true);
    setNotice("");
    try {
      const latest = await inspect(noteKey);
      if (note.exists && !latest.exists)
        throw Error("ノートが移動されました。作成状況を確認してください");
      if (!latest.exists && !hasData && !confirmed) {
        setConfirmDay(day);
        return;
      }
      setConfirmDay(null);
      if (!latest.exists) setNotice("生成中…");
      const path = latest.exists ? latest.path :
        await createPlannerNote(weekly ? "week" : monthly ? "month" : "day", day, noteKey);
      setNotice(latest.exists ? "" : "生成完了");
      returnMonthly = monthly;
      returnWeekly = weekly;
      returnDay = day;
      try {
        await open(path);
      } catch (e) {
        returnDay = null;
        // Issue #18: nothing was opened; the reason and a new press are enough.
        if (e?.saveFailed) throw e;
        throw Error("ノートは作成済みです。表示に失敗しました。");
      }
    } catch (e) {
      setNotice((returnDay || note.exists ? "" : "操作失敗　") + e.message);
    } finally {
      noteBusy = false;
      if (active.current) {
        setBusy(false);
        checkAgain((n) => n + 1);
      }
    }
  }
  async function testWeeklyPages() {
    if (noteBusy) return;
    noteBusy = true;
    setBusy(true);
    try {
      const day = "2026-12-17";
      const demo = monthOverflowDemo(true);
      await open(
        await create(day, [], [6, 24], {
          monthKey: "Weekly-Layout-030",
          pages: [weekPaper(day, demo), weekPaper(day, demo, true)],
        }),
      );
    } catch (error) {
      setNotice(error.message);
    } finally {
      noteBusy = false;
      if (active.current) setBusy(false);
    }
  }
  async function testPaper(month, overflowDemo = false) {
    if (noteBusy) return;
    noteBusy = true;
    setBusy(true);
    setNotice("");
    try {
      if (month) {
        const day = month + "-01";
        const path = await create(day, [], cache.range, {
          monthKey: overflowDemo
            ? "Monthly-Overflow-023"
            : "Monthly-022-" + month,
          monthPaper: monthPaper(
            day,
            overflowDemo ? monthOverflowDemo() : entries,
          ),
        });
        await open(path);
      } else await openBandTest();
    } catch (e) {
      setNotice(e.message);
    } finally {
      noteBusy = false;
      if (active.current) setBusy(false);
    }
  }
  function configure() {
    // Issue #13: read again on opening; the tab may have been switched or moved
    // (dragged) while this view stayed mounted.
    Promise.resolve(floatingTab.enabled?.())
      .then((value) => typeof value === "boolean" && setTabEnabled(value))
      .catch(() => {});
    Promise.resolve(floatingTab.position?.())
      .then((value) => value && setTabPosition(value))
      .catch(() => {});
    Promise.resolve(files.noteRootName?.())
      .then((value) => {
        if (typeof value !== "string") return;
        // v1.1.0: say why the notes are still in Note/Planner.
        const moved = !/^Note\/Planner(-Lab-[a-z]+)?$/.test(value);
        const why = lastRootMove();
        setNoteRoot(
          moved
            ? value
            : value +
                (why === "conflict"
                  ? "（Note/Techoに既存のファイルがあるため移行していません）"
                  : "（Note/Techoへの移行待ち：手帳以外のノートを表示中に手帳を開くと移行します）"),
        );
      })
      .catch(() => {});
    setSourceName("");
    setSourceUrl("");
    setEditing(null);
    setStart(String(cache.range[0]));
    setEnd(String(cache.range[1]));
    setSettings(true);
    setNotice("");
  }
  async function saveSettings() {
    const lo = Number(start),
      hi = Number(end);
    if (
      !/^\d{1,2}$/.test(start) ||
      !/^\d{1,2}$/.test(end) ||
      lo >= hi ||
      hi > 24
    ) {
      setNotice("時間軸は0〜24の整数で、開始を終了より前に指定してください");
      return;
    }
    try {
      await persist({
        ...cache,
        range: [lo, hi],
      });
      setSettings(false);
      setNotice("");
    } catch {
      setNotice("設定を保存できません");
    }
  }
  async function saveSources(calendars) {
    if (refreshTask) return;
    try {
      await persist({ ...cache, calendars });
    } catch {
      setNotice("カレンダー設定を保存できません");
    }
  }
  async function importSubscriptionUrl() {
    setBusy(true);
    try {
      const text = await pickSubscriptionText();
      if (text == null) return;
      const url = subscriptionUrlFromText(text);
      if (!url) {
        setNotice("テキストにHTTPSの購読URLを1件だけ記入してください");
        return;
      }
      setSourceUrl(url);
      setNotice("URLを入力しました。「ICS購読URLを追加」で登録します");
    } catch {
      setNotice("テキストを読み込めません（UTF-8、16 KBまで）");
    } finally {
      setBusy(false);
    }
  }
  async function register(kind) {
    setBusy(true);
    try {
      const source = kind === "file" ? await pickICS() : sourceUrl.trim();
      if (!source) return;
      if (kind === "url" && !isSubscriptionUrl(source)) {
        setNotice("HTTPSの購読URLを指定してください");
        return;
      }
      if (sources.some((c) => c.kind === kind && c.source === source)) {
        setNotice("同じ取得元は登録済みです");
        return;
      }
      const number = cache.nextCalendarNumber ?? sources.length + 1;
      const calendar = {
        id: "source-" + number,
        number,
        kind,
        source,
        visible: true,
        name: sourceName.trim() || (kind === "file" ? "ローカル" : "購読"),
      };
      await persist({
        ...cache,
        calendars: [...sources, calendar],
        nextCalendarNumber: number + 1,
      });
      setSourceName("");
      setSourceUrl("");
      setNotice("");
      await refresh();
    } catch {
      setNotice("カレンダーを登録できません");
    } finally {
      setBusy(false);
    }
  }
  async function toggleFloatingTab() {
    setBusy(true);
    try {
      setTabEnabled(await floatingTab.setEnabled(!tabEnabled));
      setNotice("");
      void floatingSync.run();
    } catch (error) {
      setNotice(
        error?.code === "OVERLAY_PERMISSION"
          ? "フローティング表示の権限がありません"
          : "フローティング表示の設定を保存できません",
      );
    } finally {
      setBusy(false);
    }
  }
  const navigatorKeys = noteKeys(day);
  const navigatorMonth = day.slice(0, 7);
  const visibleDates = useMemo(
    () => monthDays(navigatorMonth + "-01"),
    [navigatorMonth],
  );
  useEffect(() => {
    if (navigator && ready)
      visibleDates.forEach((key) => navigatorStatus.check(key));
  }, [navigator, ready, visibleDates]);
  useEffect(() => {
    if (navigator && ready)
      Object.values(noteKeys(day)).forEach((key) => navigatorStatus.check(key));
  }, [navigator, ready, day]);
  const navigatorFlags = Object.fromEntries(
    Object.entries(navigatorKeys).map(([kind, key]) => [
      kind,
      navigatorStatus.value(key),
    ]),
  );
  // Issue #10: recomputed when the fetched data, the existence flags or a manual
  // update change; kept as is while a fetch runs.
  const [updateMarks, setUpdateMarks] = useState({});
  const flagsKey = JSON.stringify(navigatorFlags);
  useEffect(() => {
    if (!navigator || !ready || refreshTask) return;
    let current = true;
    (async () => {
      const found = {};
      for (const [kind, key] of Object.entries(navigatorKeys)) {
        if (navigatorFlags[kind] !== true) continue;
        try {
          found[kind] = await scheduleUpdateMark(key, day);
        } catch {
          found[kind] = "update";
        }
      }
      if (current) setUpdateMarks(found);
    })();
    return () => {
      current = false;
    };
  }, [navigator, ready, day, cache, status, flagsKey, busy]);
  const navigatorMarks = Object.fromEntries(
    visibleDates.map((key) => [key, navigatorStatus.value(key) === true]),
  );
  async function refreshNavigator() {
    const keys = new Set([...visibleDates, ...Object.values(navigatorKeys)]);
    await Promise.all([
      refresh(),
      ...Array.from(keys, (key) => navigatorStatus.check(key, true)),
    ]);
  }
  async function accessNavigatorNote(kind, confirmed = false, force = false, viaTab = false) {
    if (noteBusy || !ready) return;
    // Issue #13 review: a floating-tab press always closes the navigator afterwards.
    const tabLaunch = viaTab || fromFloatingTab;
    noteBusy = true;
    setBusy(true);
    setNotice("");
    const key = navigatorKeys[kind];
    try {
      const started = Date.now();
      let existing;
      try {
        existing = await inspect(key);
        navigatorStatus.record(key, existing.exists);
        globalThis.plannerScheduleTiming?.({ exists: Date.now() - started });
      } catch {
        navigatorStatus.record(key, "error");
        throw Error("確認失敗");
      }
      if (force && !existing.exists) {
        setNotice("更新するノートが見つかりません。");
        return;
      }
      if (
        !existing.exists &&
        (!confirmed || (!hasData && !confirmation?.empty))
      ) {
        setConfirmation({ kind, empty: !hasData, label: key });
        return;
      }
      setConfirmation(null);
      let path = existing.path;
      // Issue #10: a tap only shows an existing note; only the long-press (force)
      // fetches and updates it.
      if (existing.exists && force) {
        try {
          await refresh();
          const result = await updateSchedule(key, path, noteEntries, emptyText(registeredCalendars(cache), day), force);
          if (result === "legacy") Alert.alert("予定を更新", "旧形式のノートは閲覧・筆記できます。");
          if (result === "updated") await markNeedsUpdate(key, false);
        } catch (error) {
          if (error?.needsUpdate === true) await markNeedsUpdate(key, true);
          const reason = [
            "標準ノートを閉じてから予定を更新してください",
            "予定レイヤーが削除または改名されています",
            "背景やページ順序が変わっています",
            "開いているノートを確認できません",
            "ノートのページ構成が変わっています",
            "紙面寸法が変わっています",
            "予定の描画件数が一致しません",
            "予定の描画に失敗しました",
            "予定更新を確定できません",
            "作業用ノートを準備できません",
            "元ノートを読み取れません",
            "更新作業領域を準備できません",
            "作業用ノートをコピーできません",
            "コピー中に元ノートが変わりました",
            "作業ファイルを整理できません",
            "予定更新の復旧状態を確認してください",
            "ページ数を確認できません",
            "ページ数が変わりました",
            "予定レイヤーを確認できません",
            "レイヤーを再確認できません",
            "紙面寸法を確認できません",
            "背景を確認できません",
            "背景の識別情報を取得できません",
            "旧予定を消去できません",
            "ファイル権限が必要です",
            // Issue #6: open-note update.
            "開いているノートを予定の更新対象として確認できません。更新を中止しました",
            "前回の予定データがないため、開いたままでは更新できません。ノートを閉じてから予定を更新してください",
            "予定を更新できなかったため、元の予定に戻しました",
            "予定を更新できず、元の予定にも戻せませんでした。ノートを確認し、もう一度予定を更新してください",
          ].find((message) => message === error?.message);
          setNotice((reason || "予定を安全に更新できませんでした") +
            "。保存済みのノートを表示します。");
        }
      }
      if (!existing.exists) path = await createPlannerNote(kind, day, key);
      navigatorStatus.record(key, true);
      returnNoteKey = key;
      returnMonthly = true;
      returnWeekly = false;
      returnDay = day;
      navigatorReturnDay = day;
      let shownAs = "opened";
      try {
        const opening = Date.now();
        let shown = false;
        try {
          shown = existing.exists && (await isOpen(path));
        } catch {}
        if (shown) {
          // Issue #10: already open in the note app; do not open it again.
          if (!tabLaunch) await showOpenNote();
        } else {
          shownAs = await open(path);
          // Issue #8: the file screen came up under the navigator; uncover it.
          if (shownAs === "fileList" && !tabLaunch) await showOpenNote();
        }
        globalThis.plannerScheduleTiming?.({ open: Date.now() - opening, reopened: !shown, shownAs });
      } catch (error) {
        returnDay = null;
        navigatorReturnDay = null;
        returnNoteKey = null;
        if (error?.plannerDetail) throw error;
        throw Error("ノートは作成済みです。表示に失敗しました。");
      }
      if (tabLaunch) {
        try {
          if (!(await closeTabLaunch())) throw Error();
          if (active.current) setFromFloatingTab(false);
        } catch {
          if (active.current)
            setNotice(
              shownAs === "fileList"
                ? "ファイル画面に手帳ノートを表示しました。右上の「閉じる」で戻り、ノートを押してください。"
                : "ノートを開きました。右上の「閉じる」で表示してください。",
            );
        }
      }
    } catch (e) {
      setConfirmation(null);
      setNotice(
        e?.plannerDetail
          ? e.message
          : e?.message === "確認失敗"
            ? "ノートの有無を確認できませんでした。もう一度押してください。"
            : "ノートを表示できませんでした。もう一度押してください。",
      );
    } finally {
      noteBusy = false;
      if (active.current) setBusy(false);
    }
  }
  // Issue #13: a 30 / 7 / 1 press from the floating tab, once today is shown. A tap
  // takes the navigator's own path (show, or the creation dialog); a long press on a
  // created note opens the navigator's "予定を更新" dialog (#10). A long press on a
  // note not created yet is handled like a tap.
  useEffect(() => {
    if (!navigator || !ready || !tabRequest || busy || day !== tabRequest.day) return;
    const { target: kind, long } = tabRequest;
    setTabRequest(null);
    (async () => {
      if (long && (await navigatorStatus.check(navigatorKeys[kind], true)) === true)
        setUpdatePrompt(kind);
      else await accessNavigatorNote(kind, false, false, true);
    })();
  }, [navigator, ready, tabRequest, busy, day]);
  async function moveTab(change) {
    if (!tabPosition) return;
    try {
      // Read again: the tab may have been dragged since the settings opened.
      const { side, offset, step, maxOffset } = await floatingTab.position();
      const next =
        change === "reset"
          ? ["right", -1]
          : change === "side"
            ? [side === "left" ? "right" : "left", offset]
            : [side, Math.max(0, Math.min(maxOffset, offset + (change === "up" ? step : -step)))];
      setTabPosition(await floatingTab.setPosition(...next));
      setNotice("");
    } catch {
      setNotice("フローティングタブの位置を保存できません");
    }
  }
  async function updateNavigatorSettings(changes) {
    if (refreshTask || (changes.workHours && !validWorkHours(changes.workHours))) return false;
    try {
      await persist({ ...cache, ...changes });
      setNotice("");
      return true;
    } catch {
      setNotice("設定を保存できません");
      return false;
    }
  }
  async function saveNavigatorCalendar(draft) {
    if (refreshTask) throw Error("取得完了後に保存してください");
    const source = draft.source.trim();
    if (!source || (draft.kind === "url" && !isSubscriptionUrl(source)))
      throw Error("有効な取得元を指定してください");
    const current = registeredCalendars(cache);
    const old = current.find((item) => item.id === draft.id);
    const icon = Object.hasOwn(sourceIcons, draft.icon) ? draft.icon : "";
    const followFeed = draft.followFeed === true;
    const name =
      draft.name.trim() || (draft.kind === "file" ? "ローカル" : "購読");
    if (old && old.kind === draft.kind && old.source === source) {
      await persist({
        ...cache,
        calendars: current.map((item) =>
          item.id === old.id
            ? {
                ...item,
                name,
                icon,
                followFeed,
                latestFeed: followFeed ? item.latestFeed : undefined,
              }
            : item,
        ),
      });
      if (followFeed && !old.followFeed) void refresh();
      return;
    }
    if (
      current.some((item) => item.kind === draft.kind && item.source === source)
    )
      throw Error("同じ取得元は登録済みです");
    const number = Math.max(
      cache.nextCalendarNumber || 1,
      ...current.map((item, i) => (item.number ?? i + 1) + 1),
    );
    const item = {
      id: "source-" + number,
      number,
      name,
      icon,
      source,
      kind: draft.kind,
      followFeed,
      visible: true,
    };
    await persist({
      ...cache,
      calendars: [...current, item],
      nextCalendarNumber: number + 1,
    });
    void refresh();
  }
  const blocked = busy || !ready;
  if (navigator)
    return (
      <Navigator
        day={day}
        selected={choose}
        entries={navigatorEntries}
        marked={navigatorMarks}
        flags={navigatorFlags}
        updates={updateMarks}
        sources={sources}
        status={status}
        fetchLines={fetchNotice({
          loading: !!refreshTask,
          sources,
          run: fetchRun,
          maxLines: notice ? 3 : 5,
        })}
        notice={notice}
        busy={busy}
        loading={!!refreshTask}
        ready={ready}
        refresh={refreshNavigator}
        requestNote={accessNavigatorNote}
        updateNote={(kind) => accessNavigatorNote(kind, false, true)}
        confirmation={confirmation}
        cancelNote={() => setConfirmation(null)}
        approveNote={() =>
          confirmation && accessNavigatorNote(confirmation.kind, true)
        }
        settings={settings}
        openSettings={configure}
        closeSettings={() => {
          setSettings(false);
          setNotice("");
        }}
        settingsValue={{
          ...cache,
          version: "1.1.4",
          noteRoot,
        }}
        saveSetting={updateNavigatorSettings}
        tabEnabled={tabEnabled}
        toggleTab={toggleFloatingTab}
        tabPosition={tabPosition}
        moveTab={moveTab}
        updatePrompt={updatePrompt}
        clearUpdatePrompt={() => setUpdatePrompt(null)}
        saveCalendar={saveNavigatorCalendar}
        pickCalendarFile={pickICS}
        cancelCalendarPick={abandonPick}
        readCalendarUrl={async () => {
          const text = await pickSubscriptionText();
          if (text == null) return null;
          const url = subscriptionUrlFromText(text);
          if (!url) throw Error("無効なURL");
          return url;
        }}
        setCalendarVisible={(calendar, visible) =>
          saveSources(
            registeredCalendars(cache).map((item) =>
              item.id === calendar.id ? { ...item, visible } : item,
            ),
          )
        }
        deleteCalendar={(calendar, done) =>
          Alert.alert(
            "登録を削除しますか？",
            "この取得元の端末内履歴も削除します。",
            [
              { text: "戻る", style: "cancel" },
              {
                text: "削除",
                style: "destructive",
                onPress: async () => {
                  if (
                    await updateNavigatorSettings({
                      calendars: registeredCalendars(cache).filter(
                        (item) => item.id !== calendar.id,
                      ),
                    })
                  )
                    done();
                },
              },
            ],
          )
        }
        fromTab={fromFloatingTab}
        close={async () => {
          try {
            if (!(await closeTabLaunch())) throw Error();
            setFromFloatingTab(false);
          } catch {
            setNotice("起動元へ戻れません");
          }
        }}
      />
    );
  return (
    <SafeAreaView style={s.page}>
      <ScrollView
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
      >
        {(fromFloatingTab || (settings && tabEnabled)) && (
          <Button
            label="起動元へ戻る"
            disabled={busy}
            onPress={async () => {
              try {
                if (!(await closeTabLaunch())) throw Error();
                setFromFloatingTab(false);
              } catch {
                setNotice("起動元へ戻れません");
              }
            }}
          />
        )}
        {settings ? (
          <>
            <Text style={s.title}>手帳設定</Text>
            <Button
              label={
                tabEnabled
                  ? "フローティングボタンを無効にする"
                  : "フローティングボタンを有効にする"
              }
              disabled={blocked}
              onPress={toggleFloatingTab}
            />
            <Button
              label="公開ICSの通信テスト"
              disabled={blocked || !!refreshTask}
              onPress={async () => {
                setBusy(true);
                setProbeResult(null);
                try {
                  setProbeResult(
                    await probeHttps({
                      nativeRead: (url) => files.readSubscription(url),
                      requestInternet: requestInternet,
                    }),
                  );
                } finally {
                  setBusy(false);
                }
              }}
            />
            {probeResult && (
              <Text selectable style={s.detail}>
                権限確認前 {probeResult.before} ／ 権限 {probeResult.permission}{" "}
                ／ 権限確認後 {probeResult.after} ／ fetch {probeResult.js}
              </Text>
            )}
            <Text style={s.label}>カレンダー</Text>
            {sources.map((calendar, index) => (
              <View key={calendar.id}>
                <Text style={s.label}>
                  [{calendar.number ?? index + 1}] {calendar.name}　
                  {calendar.kind === "url" ? "購読" : "ローカル"}
                </Text>
                <Text style={s.detail}>
                  {calendar.status || "未取得"}
                  {calendar.diagnostic ? "（" + calendar.diagnostic + "）" : ""}
                  　
                  {calendar.lastSuccess
                    ? "最終成功 " +
                      new Date(calendar.lastSuccess).toLocaleString("ja-JP")
                    : "最終成功なし"}
                </Text>
                <View style={s.row}>
                  <Button
                    label={
                      calendar.visible === false ? "表示する" : "非表示にする"
                    }
                    disabled={blocked || !!refreshTask}
                    onPress={() =>
                      saveSources(
                        sources.map((c) =>
                          c.id === calendar.id
                            ? { ...c, visible: c.visible === false }
                            : c,
                        ),
                      )
                    }
                  />
                  <Button
                    label="名称変更"
                    disabled={blocked || !!refreshTask}
                    onPress={() => {
                      setEditing(calendar.id);
                      setSourceName(calendar.name);
                    }}
                  />
                  <Button
                    label="削除"
                    disabled={blocked || !!refreshTask}
                    onPress={() =>
                      Alert.alert(
                        "登録を削除しますか？",
                        "この取得元の端末内履歴も削除します。",
                        [
                          { text: "戻る", style: "cancel" },
                          {
                            text: "削除",
                            style: "destructive",
                            onPress: () =>
                              saveSources(
                                registeredCalendars(cache).filter(
                                  (c) => c.id !== calendar.id,
                                ),
                              ),
                          },
                        ],
                      )
                    }
                  />
                </View>
              </View>
            ))}
            <TextInput
              accessibilityLabel="カレンダー名"
              placeholder="カレンダー名"
              style={s.input}
              value={sourceName}
              onChangeText={setSourceName}
            />
            {editing ? (
              <View style={s.row}>
                <Button
                  label="名称を保存"
                  disabled={blocked || !!refreshTask || !sourceName.trim()}
                  onPress={async () => {
                    await saveSources(
                      sources.map((c) =>
                        c.id === editing
                          ? { ...c, name: sourceName.trim() }
                          : c,
                      ),
                    );
                    setEditing(null);
                    setSourceName("");
                  }}
                />
                <Button
                  label="取消"
                  onPress={() => {
                    setEditing(null);
                    setSourceName("");
                  }}
                />
              </View>
            ) : (
              <>
                <Button
                  label="ローカルICSを追加"
                  onPress={() => register("file")}
                  disabled={blocked || !!refreshTask}
                />
                <TextInput
                  accessibilityLabel="ICS購読URL"
                  placeholder="HTTPSのICS購読URL"
                  style={s.input}
                  value={sourceUrl}
                  onChangeText={setSourceUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                />
                <Button
                  label="テキストからURLを入力"
                  onPress={importSubscriptionUrl}
                  disabled={blocked || !!refreshTask}
                />
                <Button
                  label="ICS購読URLを追加"
                  onPress={() => register("url")}
                  disabled={blocked || !!refreshTask || !sourceUrl.trim()}
                />
              </>
            )}
            <Text style={s.label}>時間軸（24時間制）</Text>
            <View style={s.row}>
              <TextInput
                accessibilityLabel="開始時"
                keyboardType="number-pad"
                style={s.input}
                value={start}
                onChangeText={setStart}
              />
              <Text>〜</Text>
              <TextInput
                accessibilityLabel="終了時"
                keyboardType="number-pad"
                style={s.input}
                value={end}
                onChangeText={setEnd}
              />
            </View>
            <Text style={s.detail}>新しく作るノートに適用します。</Text>
            <Button
              label="架空予定で縦帯をテスト"
              onPress={() => testPaper()}
              disabled={blocked}
            />
            {["2027-02", "2026-12", "2026-11"].map((month) => (
              <Button
                key={month}
                label={month + " 比較ノート"}
                disabled={blocked}
                onPress={() => testPaper(month)}
              />
            ))}
            <Button
              label="長い件名・5件の比較ノート"
              onPress={() => testPaper("2026-12", true)}
              disabled={blocked}
            />
            <Button
              label="週間2ページの比較ノート"
              onPress={testWeeklyPages}
              disabled={blocked}
            />
            <Text style={s.detail}>保存先　Note/Techo　・　版 0.3.8</Text>
            <View style={s.row}>
              <Button
                label="保存"
                onPress={saveSettings}
                disabled={blocked || !!refreshTask}
              />
              <Button label="戻る" onPress={() => setSettings(false)} />
            </View>
          </>
        ) : weekly ? (
          <>
            <Text style={s.title}>
              {week.isoYear}年 {week.isoWeek}週
            </Text>
            <Text style={s.detail}>
              {week.monday} 〜 {week.days[6]}
            </Text>
            <View style={s.row}>
              <Button
                label="前週"
                onPress={() => choose(shift(day, -7))}
                disabled={busy}
              />
              <Button
                label="翌週"
                onPress={() => choose(shift(day, 7))}
                disabled={busy}
              />
            </View>
            {week.days.map((date) => (
              <View key={date} style={s.event}>
                <Button
                  label={
                    caption(date) +
                    (marked[date] ? "　●" : marked[date] === null ? "　?" : "")
                  }
                  onPress={() => {
                    choose(date);
                    setMonthly(false);
                    setWeekly(false);
                  }}
                  disabled={busy}
                />
                <Text style={s.detail}>
                  {almanac(date)?.term} {almanac(date)?.moon}
                  {almanac(date)?.rokuyo}
                </Text>
                {entries(date).map((event, i) => (
                  <Text key={i} style={s.eventText}>
                    {timeLabel(event, date)}　
                    {event.sourceMark ? "[" + event.sourceMark + "] " : ""}
                    {event.title}
                  </Text>
                ))}
              </View>
            ))}
            <Button
              label={
                note?.day !== noteKey ? "確認中" : note.exists ? "表示" : "作成"
              }
              disabled={blocked || note?.day !== noteKey}
              onPress={() => act()}
            />
            <View style={s.row}>
              <Button
                label="月間"
                onPress={() => {
                  setWeekly(false);
                  setMonthly(true);
                }}
                disabled={busy}
              />
              <Button
                label="今日"
                onPress={() => {
                  choose(dayKey());
                  setWeekly(false);
                }}
                disabled={busy}
              />
              <Button
                label="更新"
                onPress={() => refresh()}
                disabled={blocked || !sources.length || !!refreshTask}
              />
              <Button label="設定" onPress={configure} disabled={blocked} />
            </View>
          </>
        ) : monthly ? (
          <>
            <View style={s.row}>
              <Button
                label="前月"
                onPress={() => choose(shiftMonth(day, -1))}
              />
              <Button label="翌月" onPress={() => choose(shiftMonth(day, 1))} />
            </View>
            <Button
              label="週間"
              disabled={busy}
              onPress={() => {
                setMonthly(false);
                setWeekly(true);
              }}
            />
            <MonthView
              day={day}
              data={entries}
              marked={marked}
              disabled={busy}
              onWeek={(selected) => {
                if (!selected.days.includes(day)) choose(selected.monday);
                setMonthly(false);
                setWeekly(true);
              }}
              onSelect={(date) => {
                choose(date);
                setMonthly(false);
              }}
            />
            <Button
              label={
                note?.day !== noteKey ? "確認中" : note.exists ? "表示" : "作成"
              }
              disabled={blocked || note?.day !== noteKey}
              onPress={() => act()}
            />
            <View style={s.row}>
              <Button
                label="今日"
                onPress={() => {
                  choose(dayKey());
                  setMonthly(false);
                }}
              />
              <Button
                label="更新"
                onPress={() => refresh()}
                disabled={blocked || !sources.length || !!refreshTask}
              />
              <Button label="設定" onPress={configure} disabled={blocked} />
            </View>
          </>
        ) : (
          <>
            <Button
              label="月間"
              onPress={() => setMonthly(true)}
              disabled={busy}
            />
            <Button
              label="週間"
              disabled={busy}
              onPress={() => setWeekly(true)}
            />
            <View style={s.dateBand}>
              <Text style={s.numeral}>{day.slice(-2)}</Text>
              <Text style={s.title}>
                {day.slice(0, 4)}年 {Number(day.slice(5, 7))}月　
                {"日月火水木金土"[dateAt(day).getDay()]}曜日
              </Text>
            </View>
            <View style={s.row}>
              <Button
                label="前日"
                onPress={() => choose(shift(day, -1))}
                disabled={busy}
              />
              <Button
                label="今日"
                onPress={() => choose(dayKey())}
                disabled={busy}
              />
              <Button
                label="翌日"
                onPress={() => choose(shift(day, 1))}
                disabled={busy}
              />
            </View>
            <View style={s.row}>
              <TextInput
                accessibilityLabel="選択日 YYYY-MM-DD"
                style={s.input}
                value={field}
                onChangeText={setField}
                autoCapitalize="none"
                returnKeyType="go"
                onSubmitEditing={() => choose(field)}
              />
              <Button
                label="移動"
                onPress={() => choose(field)}
                disabled={busy}
              />
            </View>
            <View style={s.row}>
              <Button
                label={
                  note?.day !== noteKey
                    ? "確認中"
                    : note.exists
                      ? "表示"
                      : "作成"
                }
                onPress={() => act(false)}
                disabled={
                  blocked ||
                  note?.day !== noteKey ||
                  (!note.exists && !!rows.error)
                }
              />
            </View>
            {note?.interrupted && (
              <Text style={s.detail}>
                中断した作業記録があります。正規ノートと別に保管しています。
              </Text>
            )}
            <Text style={s.label}>
              予定　{rows.error || !hasData ? "" : rows.list.length + "件"}
            </Text>
            {rows.error ? (
              <Text style={s.detail}>{rows.error}</Text>
            ) : rows.list.length ? (
              rows.list.map((r, i) => (
                <View key={r.uid + "/" + r.start + "/" + i} style={s.event}>
                  <Text style={s.detail}>
                    {timeLabel(r, day)}　［{r.calendarName}］
                  </Text>
                  <Text style={s.eventText}>{r.title}</Text>
                </View>
              ))
            ) : (
              <Text style={s.detail}>{emptyText(sources, day)}</Text>
            )}
            <View style={s.row}>
              <Button
                label="更新"
                onPress={() => refresh()}
                disabled={blocked || !sources.length || !!refreshTask}
              />
              <Button label="設定" onPress={configure} disabled={blocked} />
            </View>
          </>
        )}
        {confirmDay === day && (
          <View>
            <Text style={s.eventText}>
              カレンダーは未取得です。予定が反映されません。
            </Text>
            <View style={s.row}>
              <Button label="戻る" onPress={() => setConfirmDay(null)} />
              <Button
                label="予定なしで作成"
                disabled={blocked}
                onPress={() => act(true)}
              />
            </View>
          </View>
        )}
        <Text style={s.detail}>
          {status}
          {saveFailed ? "（保存）" : ""}　
          {sources.length === 1 && sources[0].lastSuccess
            ? "最終成功 " +
              new Date(sources[0].lastSuccess).toLocaleString("ja-JP")
            : ""}
        </Text>
        {!!notice && (
          <Text selectable accessibilityLiveRegion="polite" style={s.eventText}>
            {notice}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  dateBand: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    borderBottomWidth: 2,
  },
  numeral: { fontSize: 64, fontWeight: "700", color: "#111" },
  page: { flex: 1, backgroundColor: "white" },
  content: { padding: ui.padding, gap: ui.gap },
  title: { fontSize: ui.title, color: "black", fontWeight: "700" },
  label: {
    fontSize: ui.body,
    fontWeight: "600",
    color: "black",
    marginTop: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: ui.gap,
  },
  button: {
    flexGrow: 1,
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: "#333",
    minHeight: ui.tap,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  disabled: { borderColor: "#999" },
  buttonText: { fontSize: ui.body, color: "#111" },
  input: {
    minWidth: 65,
    fontSize: ui.body,
    color: "black",
    borderBottomWidth: 1,
    minHeight: ui.tap,
  },
  detail: { fontSize: ui.small, color: "#333" },
  event: {
    flexDirection: "row",
    gap: 12,
    flexWrap: "wrap",
    paddingVertical: 8,
    borderTopWidth: 1,
    borderColor: "#999",
  },
  eventText: { fontSize: ui.body, color: "#111" },
});

function MonthView({ day, data, marked, disabled, onSelect, onWeek }) {
  return (
    <View>
      <Text style={monthStyles.title}>
        {day.slice(0, 4)}年 {Number(day.slice(5, 7))}月　{monthNames(day)}
      </Text>
      <View style={monthStyles.row}>
        <Text style={monthStyles.week}>週</Text>
        {Array.from("月火水木金土日", (name) => (
          <Text key={name} style={monthStyles.heading}>
            {name}
          </Text>
        ))}
      </View>
      {monthWeeks(day).map((week) => (
        <View key={week.monday} style={monthStyles.row}>
          <Pressable
            style={monthStyles.week}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={
              week.isoWeek +
              "週" +
              (marked[weekNoteKey(week)] ? " 作成済み" : "")
            }
            onPress={() => onWeek(week)}
          >
            <Text>{week.isoWeek}</Text>
            {marked[weekNoteKey(week)] && <Text>●</Text>}
            {marked[weekNoteKey(week)] === null && <Text>?</Text>}
          </Pressable>
          {week.days.map((date, i) => {
            const calendar = almanac(date);
            let events;
            try {
              events = data(date);
            } catch {
              events = null;
            }
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                disabled={disabled}
                accessibilityLabel={date + (marked[date] ? " 作成済み" : "")}
                onPress={() => onSelect(date)}
                style={[monthStyles.cell, i >= 5 && monthStyles.weekend]}
              >
                <Text
                  style={[
                    monthStyles.number,
                    date.slice(0, 7) !== day.slice(0, 7) &&
                      monthStyles.adjacent,
                  ]}
                >
                  {Number(date.slice(-2))}
                  {marked[date] ? " ●" : marked[date] === null ? " ?" : ""}
                </Text>
                {calendar && (
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 12, color: "#555" }}
                  >
                    {calendar.term} {calendar.moon}
                    {calendar.rokuyo}
                  </Text>
                )}
                {events ? (
                  events
                    .slice(0, events.length > 3 ? 2 : 3)
                    .map((event, index) => (
                      <Text key={index} numberOfLines={1}>
                        {event.sourceMark ? "[" + event.sourceMark + "] " : ""}
                        {event.title}
                      </Text>
                    ))
                ) : (
                  <Text>取得データを確認できません</Text>
                )}
                {events?.length > 3 && <Text>ほか{events.length - 2}件</Text>}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
const monthStyles = StyleSheet.create({
  title: { fontFamily: "serif", fontSize: 32, color: "#111" },
  row: { flexDirection: "row" },
  week: { width: 26, textAlign: "center", color: "#555" },
  heading: { flex: 1, textAlign: "center" },
  cell: {
    flex: 1,
    minHeight: 55,
    padding: 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "#999",
  },
  weekend: { backgroundColor: "#eee" },
  number: { fontFamily: "serif", color: "#111", fontSize: 18 },
  adjacent: { color: "#666" },
});
