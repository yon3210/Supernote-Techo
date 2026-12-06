const test = require("node:test");
const assert = require("node:assert/strict");
const {
  registeredCalendars,
  refreshCalendars,
  refreshCalendarGroups,
  calendarEntries,
} = require("../src/calendarSources");
const fixture = require("node:fs").readFileSync(
  "fixtures/weekly-boundary-demo.ics",
  "utf8",
);

test("source failure preserves the last successful calendar and duplicate UIDs stay independent", async () => {
  const migrated = registeredCalendars({ source: "demo.ics", name: "架空1" });
  const sources = [
    ...migrated,
    {
      id: "second",
      kind: "url",
      source: "https://example.invalid/demo.ics",
      name: "架空2",
    },
  ];
  const read = async () => fixture;
  const success = await refreshCalendars(sources, {
    readFile: read,
    readSubscription: read,
    now: () => "first",
  });
  const failure = await refreshCalendars(success, {
    readFile: read,
    readSubscription: async () => {
      throw Error();
    },
    now: () => "second",
  });
  assert.equal(failure[1].lastSuccess, "first");
  assert.equal(failure[1].status, "取得失敗");
  const rows = calendarEntries(failure, "2026-12-21");
  assert.deepEqual(
    rows.map((e) => e.calendarId),
    ["local-1", "second"],
  );
  assert.equal(rows[0].uid, rows[1].uid);
  assert.equal(
    calendarEntries([{ ...failure[1], visible: false }], "2026-12-21").length,
    0,
  );
  const recovered = await refreshCalendars(failure, {
    readFile: read,
    readSubscription: read,
    now: () => "recovered",
  });
  assert.equal(recovered[1].lastSuccess, "recovered");
  assert.equal(recovered[1].status, "取得成功");
  assert.deepEqual(calendarEntries(recovered, "2026-12-21"), rows);
});

test("source names and paper markers survive integration without changing event identity", async () => {
  const { paperEntries, isSubscriptionUrl } = require("../src/calendarSources");
  const [source] = await refreshCalendars(
    registeredCalendars({ source: "demo.ics", name: "架空1" }),
    {
      readFile: async () => fixture,
      now: () => "first",
    },
  );
  const second = { ...source, id: "second", name: "架空2", number: 2 };
  const calendars = [{ ...source, name: "変更後" }, second];
  const day = "2026-12-21";
  assert.deepEqual(
    calendarEntries(calendars, day).map((r) => r.calendarName),
    ["変更後", "架空2"],
  );
  assert.deepEqual(
    paperEntries((date) => calendarEntries(calendars, date), day).map(
      (r) => r.title,
    ),
    ["[1] 展示", "[2] 展示"],
  );
  assert.ok(isSubscriptionUrl("https://example.invalid/demo.ics?key=sample"));
  assert.equal(isSubscriptionUrl("http://example.invalid/demo.ics"), false);
  assert.equal(
    isSubscriptionUrl("https://user:pass@example.invalid/demo.ics"),
    false,
  );
});

test("subscription diagnostics expose only permitted stages or a numeric HTTP status", async () => {
  const calendar = {
    id: "test",
    kind: "url",
    source: "https://example.invalid/demo.ics",
    lastSuccess: "previous",
  };
  for (const [code, diagnostic] of [
    ["ICS_DNS", "DNS"],
    ["ICS_HTTP_404", "HTTP 404"],
    ["private-value", "通信段階不明"],
  ]) {
    const [result] = await refreshCalendars([calendar], {
      readSubscription: async () => {
        throw Object.assign(Error("private-value"), { code });
      },
    });
    assert.equal(result.diagnostic, diagnostic);
    assert.equal(result.lastSuccess, "previous");
  }
  const [invalid] = await refreshCalendars([calendar], {
    readSubscription: async () => "invalid",
  });
  assert.equal(invalid.diagnostic, "ICS解析");
});

test("subscription text preserves the URL and rejects extra content", () => {
  const { subscriptionUrlFromText } = require("../src/calendarSources");
  const url = "https://example.invalid/private/a%2Fb.ics?x=A%2B&y=2";
  assert.equal(subscriptionUrlFromText("\uFEFF \r\n" + url + "\r\n"), url);
  for (const invalid of [
    "",
    url + "\n" + url,
    "http://example.invalid/a",
    "note " + url,
  ]) {
    assert.equal(subscriptionUrlFromText(invalid), null);
  }
});

test("monthly batch matches individual days across a month and year boundary", () => {
  const {
    calendarEntries,
    calendarEntriesByDay,
  } = require("../src/calendarSources");
  const { parseCalendar } = require("../src/calendar");
  const { monthDays } = require("../src/navigatorModel");
  const data = parseCalendar(
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:series",
      "DTSTART:20261230T100000",
      "DURATION:PT1H",
      "RRULE:FREQ=DAILY;COUNT=5",
      "SUMMARY:繰返し",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:series",
      "RECURRENCE-ID:20270101T100000",
      "DTSTART:20270101T140000",
      "DURATION:PT1H",
      "SUMMARY:変更",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:span",
      "DTSTART;VALUE=DATE:20261231",
      "DTEND;VALUE=DATE:20270103",
      "SUMMARY:年越し",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:point",
      "DTSTART:20270102T000000",
      "SUMMARY:時刻のみ",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n"),
  );
  const dates = monthDays("2027-01-01");
  const sources = [
    { id: "local", name: "架空", icon: "B1", data },
    { id: "hidden", name: "非表示", visible: false, data },
  ];
  assert.deepEqual(
    calendarEntriesByDay(sources, dates),
    dates.map((date) => calendarEntries(sources, date)),
  );
});

test("monthly can follow an opted-in feed while retained history survives deletion and errors", async () => {
  const { calendarEntriesByDay } = require("../src/calendarSources");
  const source = {
    id: "remote",
    kind: "url",
    source: "https://example.invalid/calendar",
    followFeed: true,
  };
  const success = (body) => ({
    readSubscription: async () => body,
    now: () => "success",
  });
  const first = await refreshCalendars([source], success(fixture));
  const day = "2026-12-21";
  assert.ok(calendarEntriesByDay(first, [day])[0].length);
  const removed = await refreshCalendars(
    first,
    success("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n"),
  );
  assert.equal(removed[0].status, "取得成功");
  assert.deepEqual(calendarEntriesByDay(removed, [day]), [[]]);
  assert.deepEqual(calendarEntries(removed, day), calendarEntries(first, day));
  const failed = await refreshCalendars(removed, {
    readSubscription: async () => {
      throw Error();
    },
  });
  assert.deepEqual(calendarEntriesByDay(failed, [day]), [[]]);
  assert.ok(
    calendarEntriesByDay([{ ...removed[0], followFeed: false }], [day])[0]
      .length,
  );
});

test("a local source can reflect missing events without changing another source or stored history", async () => {
  const { calendarEntriesByDay } = require("../src/calendarSources");
  const optIn = {
    id: "sync",
    kind: "file",
    source: "sync.ics",
    followFeed: true,
  };
  const keep = { id: "keep", kind: "file", source: "keep.ics" };
  const day = "2026-12-21";
  const acquire = (readFile) => ({ readFile, now: () => "success" });
  const initial = await refreshCalendars(
    [optIn, keep],
    acquire(async () => fixture),
  );
  const empty = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
  const next = await refreshCalendars(
    initial,
    acquire(async () => empty),
  );
  assert.equal(next[0].status, "取得成功");
  assert.ok(calendarEntriesByDay(next, [day])[0].length > 0);
  assert.ok(
    calendarEntriesByDay(next, [day])[0].every(
      ({ calendarId }) => calendarId === "keep",
    ),
  );
  assert.deepEqual(calendarEntries(next, day), calendarEntries(initial, day));
  const failed = await refreshCalendars(
    next,
    acquire(async () => {
      throw Error();
    }),
  );
  assert.deepEqual(
    calendarEntriesByDay(failed, [day]),
    calendarEntriesByDay(next, [day]),
  );
});

test("new note inputs follow the same visibility as the monthly navigator", async () => {
  const { calendarEntriesByDay } = require("../src/calendarSources");
  const day = "2026-12-21";
  const calendars = ["latest", "history", "hidden"].map((id) => ({
    id, kind: "file", source: id, visible: id !== "hidden",
    followFeed: id === "latest",
  }));
  const first = await refreshCalendars(calendars, {
    readFile: async () => fixture,
    now: () => "success",
  });
  const updated = await refreshCalendars(first, {
    now: () => "success",
    readFile: async (source) => {
      if (source === "latest") return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
      throw Error();
    },
  });
  const rows = calendarEntries(updated, day, true);
  assert.ok(rows.length);
  assert.ok(rows.every(({ calendarId }) => calendarId === "history"));
  assert.deepEqual([rows], calendarEntriesByDay(updated, [day]));
  assert.ok(calendarEntries(updated, day).some(({ calendarId }) => calendarId === "latest"));
});

test("local ICS is published while the subscription is pending and survives DNS failure", async () => {
  const sources = [
    { id: "local", kind: "file", source: "demo.ics" },
    { id: "remote", kind: "url", source: "https://example.invalid/demo.ics" },
  ];
  const initial = await refreshCalendars(sources, {
    readFile: async () => fixture,
    readSubscription: async () => fixture,
    now: () => "previous",
  });
  let failSubscription;
  const subscription = new Promise((_, reject) => { failSubscription = reject; });
  let publishLocal;
  const localPublished = new Promise((resolve) => { publishLocal = resolve; });
  const batches = [];
  const refresh = refreshCalendarGroups(initial, {
    readFile: async () => fixture,
    readSubscription: () => subscription,
    now: () => "current",
  }, async (rows) => {
    batches.push(rows);
    if (rows[0].id === "local") publishLocal();
  });
  await localPublished;
  assert.deepEqual(batches.map(([row]) => [row.id, row.lastSuccess]), [
    ["local", "current"],
  ]);
  failSubscription(Object.assign(Error(), { code: "ICS_DNS" }));
  await refresh;
  assert.equal(batches[1][0].diagnostic, "DNS");
  assert.equal(batches[1][0].lastSuccess, "previous");
  assert.deepEqual(batches[1][0].data, initial[1].data);
});

test("an offline subscription skips authorization and network I/O", async () => {
  const { readSubscriptionWithDeadline } = require("../src/calendarSources");
  await assert.rejects(readSubscriptionWithDeadline("https://example.invalid/calendar.ics", {
    networkAvailable: async () => false,
    authorize: () => assert.fail("offline authorization"),
    read: () => assert.fail("offline network request"),
  }), { code: "ICS_OFFLINE" });
});

test("an unanswered subscription stops waiting when network state is unavailable", async () => {
  const { readSubscriptionWithDeadline } = require("../src/calendarSources");
  await assert.rejects(readSubscriptionWithDeadline("https://example.invalid/calendar.ics", {
    authorize: async () => {},
    read: () => new Promise(() => {}),
  }, 5), { code: "ICS_TIMEOUT" });
});
