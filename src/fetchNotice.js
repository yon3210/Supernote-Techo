// Issue #9 (approved 2026-12-04/05): calendar fetch results in the navigator footer.
// Nothing after a fully saved success, "カレンダーを更新中…" while fetching, and one
// short line per registered calendar otherwise. Only names and fixed phrases are
// shown: never a URL, a file path, credentials or event text. The technical
// diagnostic and the last success stay in the settings screen.

const FETCHING = "カレンダーを更新中…";
const SUCCESS = "取得成功";

// Short user-facing causes for calendarSources.js diagnostics. A cause that cannot
// be told apart is not guessed (e.g. never "ネットワーク未接続" unless offline).
function cause(calendar) {
  const code = calendar.diagnostic;
  if (calendar.kind !== "url") {
    if (code === "ICS解析") return "ICSを読み取れません";
    if (code === "履歴統合") return "予定を統合できません";
    return "ファイルを読み込めません";
  }
  if (code === "オフライン" || code === "経路なし") return "ネットワーク未接続";
  if (code === "接続" || code === "接続エラー" || code === "DNS" || code === "TLS")
    return "接続できません";
  if (code === "時間切れ") return "接続がタイムアウトしました";
  if (code === "通信権限") return "通信権限がありません";
  if (code === "HTTP 401" || code === "HTTP 403") return "アクセスが拒否されました";
  if (code === "URL検証" || code === "HTTP 404" || code === "HTTP 410")
    return "URLを確認してください";
  if (code === "ICS解析") return "ICSを読み取れません";
  if (code === "履歴統合") return "予定を統合できません";
  return "取得できません（原因不明）";
}

// What the planner shows for this calendar now: earlier data, or none at all.
function dataState(calendar) {
  return calendar.data ? "（前回取得した予定を表示）" : "（未取得）";
}

function result(calendar, outcome) {
  if (!outcome) return { failed: true, text: "未実行" + dataState(calendar) };
  if (outcome.status === SUCCESS && outcome.saved)
    return { failed: false, text: "更新完了" };
  if (outcome.status === SUCCESS)
    return { failed: true, text: "保存できませんでした" + dataState(calendar) };
  return { failed: true, text: cause(outcome) + dataState(calendar) };
}

// sources: the stored calendars (their data is what the planner shows).
// run: Map of calendar id -> { status, diagnostic, kind, saved } for the last fetch,
// or null before any fetch. Returns the footer lines.
function fetchNotice({ loading, sources, run, maxLines = 5 }) {
  if (loading) return [FETCHING];
  if (!run || !sources.length) return [];
  const rows = sources.map((calendar) => ({
    name: calendar.name || "カレンダー",
    ...result(calendar, run.get(calendar.id)),
  }));
  if (!rows.some((row) => row.failed)) return [];
  // Failures first, so the limited footer never hides one behind a success.
  const ordered = [...rows.filter((r) => r.failed), ...rows.filter((r) => !r.failed)];
  const lines = ordered.map((row) => row.name + "：" + row.text);
  if (lines.length <= maxLines) return lines;
  const shown = lines.slice(0, maxLines - 1);
  return [...shown, "ほか" + (lines.length - shown.length) + "件の結果は設定で確認できます"];
}

module.exports = { fetchNotice, FETCHING };
