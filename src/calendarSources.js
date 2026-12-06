const {
  dateAt,
  entriesForDay,
  entriesInRange,
  parseCalendar,
  shift,
} = require("./calendar");
const { merge, clipCoverage } = require("./history");

function registeredCalendars(settings) {
  if (Array.isArray(settings.calendars)) return settings.calendars;
  if (!settings.source) return [];
  const { source, name, data, lastSuccess, coverage } = settings;
  return [
    {
      id: "local-1",
      number: 1,
      kind: "file",
      source,
      name,
      data,
      lastSuccess,
      coverage,
      visible: true,
    },
  ];
}

const stages = {
  ICS_URL: "URL検証",
  ICS_CONNECT: "接続",
  ICS_HTTP: "HTTP応答",
  ICS_BODY: "本文読み込み",
  ICS_DNS: "DNS",
  ICS_TLS: "TLS",
  ICS_TIMEOUT: "時間切れ",
  ICS_CONNECT_ERROR: "接続エラー",
  ICS_OFFLINE: "オフライン",
  ICS_ROUTE: "経路なし",
  ICS_BRIDGE: "通信アダプター",
  ICS_NETWORK_POLICY: "通信実行ポリシー",
  ICS_PERMISSION: "通信権限",
};
function subscriptionDiagnostic(code) {
  if (typeof code === "string" && /^ICS_HTTP_[1-5]\d{2}$/.test(code))
    return "HTTP " + code.slice(-3);
  return Object.hasOwnProperty.call(stages, code)
    ? stages[code]
    : "通信段階不明";
}

async function readSubscriptionWithDeadline(url, io, timeout = 12000) {
  if ((await io.networkAvailable?.()) === false)
    throw Object.assign(Error("ネットワークに接続されていません"), { code: "ICS_OFFLINE" });
  await io.authorize();
  let timer;
  try {
    return await Promise.race([
      io.read(url),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(Error("購読の時間切れ"), {
          code: "ICS_TIMEOUT",
        })), timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function refreshCalendars(
  calendars,
  { readFile, readSubscription, now },
) {
  return Promise.all(
    calendars.map(async (calendar) => {
      let phase = "取得";
      try {
        const read = calendar.kind === "url" ? readSubscription : readFile;
        const body = await read(calendar.source);
        phase = "ICS解析";
        const incoming = parseCalendar(body);
        phase = "履歴統合";
        return {
          ...calendar,
          data: merge(calendar.data, incoming),
          latestFeed: calendar.followFeed === true ? incoming : undefined,
          coverage: clipCoverage(incoming),
          lastSuccess: now(),
          status: "取得成功",
          diagnostic: undefined,
        };
      } catch (error) {
        return {
          ...calendar,
          status: "取得失敗",
          diagnostic:
            phase === "取得" && calendar.kind === "url"
              ? subscriptionDiagnostic(error?.code)
              : phase,
        };
      }
    }),
  );
}

// Publish a completed source group without waiting for the other transport.
async function refreshCalendarGroups(calendars, io, accept) {
  const groups = [
    calendars.filter((calendar) => calendar.kind !== "url"),
    calendars.filter((calendar) => calendar.kind === "url"),
  ].filter((group) => group.length);
  let commits = Promise.resolve();
  return Promise.allSettled(groups.map(async (group) => {
    const rows = await refreshCalendars(group, io);
    const commit = commits.then(() => accept(rows));
    commits = commit.catch(() => {});
    await commit;
    return rows;
  }));
}

function calendarEntries(calendars, day, followLatest = false) {
  return calendarEntriesInRange(calendars, day, day, followLatest);
}

function calendarEntriesInRange(calendars, firstDay, lastDay, followLatest = false) {
  return calendars
    .flatMap((calendar, index) =>
      calendar.visible === false
        ? []
        : entriesInRange(
            followLatest && calendar.followFeed === true
              ? (calendar.latestFeed ?? calendar.data)
              : calendar.data,
            firstDay,
            lastDay,
            calendar.id,
          ).map((event) => ({
            ...event,
            calendarName: calendar.name,
            ...(calendar.icon ? { calendarIcon: calendar.icon } : {}),
            sourceMark:
              calendars.length > 1 ? String(calendar.number ?? index + 1) : "",
          })),
    )
    .sort(
      (a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        a.start - b.start ||
        a.end - b.end,
    );
}

function calendarEntriesByDay(calendars, dates) {
  if (!dates.length) return [];
  const rows = calendarEntriesInRange(
    calendars,
    dates[0],
    dates[dates.length - 1],
    true,
  );
  return dates.map((day) => {
    const lower = +dateAt(day);
    const upper = +dateAt(shift(day, 1));
    return rows.filter(
      ({ start, end }) =>
        start < upper && (end > lower || (start === end && start >= lower)),
    );
  });
}

function paperEntries(data, day) {
  const rows =
    typeof data === "function" ? data(day) : entriesForDay(data, day);
  return rows.map((row) =>
    row.sourceMark
      ? { ...row, title: "[" + row.sourceMark + "] " + row.title }
      : row,
  );
}

function isSubscriptionUrl(url) {
  return /^https:\/\/[^\s/?#@]+(?:[/?][^\s#]*)?$/i.test(url);
}

function subscriptionUrlFromText(text) {
  const url = text.trim();
  return isSubscriptionUrl(url) ? url : null;
}

module.exports = {
  registeredCalendars,
  refreshCalendars,
  refreshCalendarGroups,
  readSubscriptionWithDeadline,
  calendarEntries,
  calendarEntriesByDay,
  paperEntries,
  isSubscriptionUrl,
  subscriptionUrlFromText,
};
