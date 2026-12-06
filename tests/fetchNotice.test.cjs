// Issue #9: navigator footer lines for calendar fetch results. PC tests only.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { fetchNotice } = require("../src/fetchNotice");

const company = { id: "a", name: "会社", kind: "file", data: { events: [] } };
const personal = { id: "b", name: "個人", kind: "url", data: { events: [] } };
const ok = (kind = "file") => ({ status: "取得成功", kind, saved: true });
const fail = (kind, diagnostic) => ({ status: "取得失敗", kind, diagnostic, saved: true });

test("fetching shows a short progress line; a saved full success clears the footer", () => {
  assert.deepEqual(fetchNotice({ loading: true, sources: [company], run: null }), ["カレンダーを更新中…"]);
  assert.deepEqual(fetchNotice({ loading: false, sources: [company], run: null }), []);
  const run = new Map([["a", ok()], ["b", ok("url")]]);
  assert.deepEqual(fetchNotice({ loading: false, sources: [company, personal], run }), []);
});

test("partial failure lists each calendar, failures first, with what the planner shows", () => {
  const run = new Map([["a", ok()], ["b", fail("url", "オフライン")]]);
  assert.deepEqual(fetchNotice({ sources: [company, personal], run }), [
    "個人：ネットワーク未接続（前回取得した予定を表示）",
    "会社：更新完了",
  ]);
  // No cached data: never claims earlier events are shown.
  const fresh = { ...personal, data: null };
  assert.deepEqual(fetchNotice({ sources: [company, fresh], run }), [
    "個人：ネットワーク未接続（未取得）",
    "会社：更新完了",
  ]);
});

test("full failure keeps each cause and data state apart", () => {
  const run = new Map([["a", fail("file", "取得")], ["b", fail("url", "時間切れ")]]);
  assert.deepEqual(fetchNotice({ sources: [company, { ...personal, data: null }], run }), [
    "会社：ファイルを読み込めません（前回取得した予定を表示）",
    "個人：接続がタイムアウトしました（未取得）",
  ]);
});

test("causes map to short phrases and an unclear cause is not guessed", () => {
  const line = (kind, diagnostic) =>
    fetchNotice({ sources: [{ id: "x", name: "N", kind, data: null }], run: new Map([["x", fail(kind, diagnostic)]]) })[0];
  const cases = [
    ["url", "経路なし", "ネットワーク未接続"],
    ["url", "接続", "接続できません"],
    ["url", "DNS", "接続できません"],
    ["url", "HTTP 403", "アクセスが拒否されました"],
    ["url", "HTTP 404", "URLを確認してください"],
    ["url", "URL検証", "URLを確認してください"],
    ["url", "通信権限", "通信権限がありません"],
    ["url", "ICS解析", "ICSを読み取れません"],
    ["file", "ICS解析", "ICSを読み取れません"],
    ["file", "履歴統合", "予定を統合できません"],
    ["url", "HTTP 500", "取得できません（原因不明）"],
    ["url", "通信段階不明", "取得できません（原因不明）"],
    ["url", undefined, "取得できません（原因不明）"],
  ];
  for (const [kind, diagnostic, text] of cases) assert.equal(line(kind, diagnostic), "N：" + text + "（未取得）");
});

test("a result that was not saved, or a calendar not fetched, is never shown as done", () => {
  const run = new Map([["a", { ...ok(), saved: false }]]);
  assert.deepEqual(fetchNotice({ sources: [company, personal], run }), [
    "会社：保存できませんでした（前回取得した予定を表示）",
    "個人：未実行（前回取得した予定を表示）",
  ]);
});

test("many calendars stay within the footer; the rest are in the settings screen", () => {
  const sources = Array.from({ length: 7 }, (_, i) => ({ id: "c" + i, name: "架空" + i, kind: "url", data: null }));
  const run = new Map(sources.map(({ id }) => [id, fail("url", "オフライン")]));
  const lines = fetchNotice({ sources, run, maxLines: 3 });
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "ほか5件の結果は設定で確認できます");
  assert.equal(fetchNotice({ sources, run }).length, 5);
});
