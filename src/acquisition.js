const { parseCalendar } = require("./calendar");

const { merge, clipCoverage } = require("./history");
// Commit parsed data, source identity and success time as one stored record.
// A failed replacement leaves an existing registration and its data paired.
async function acquire(previous, source, name, { read, save, now }) {
  let current = previous;
  if (!previous.source) {
    current = { ...previous, source, name };
    await save(current);
  }
  const data = parseCalendar(await read(source));
  const archives = (current.archives || []).filter((r) => r.source !== source);
  const prior =
    current.source === source
      ? current
      : current.archives?.find((r) => r.source === source);
  if (current.source !== source && current.data)
    archives.push({ source: current.source, data: current.data });
  await save({
    ...current,
    source,
    name,
    data: merge(prior?.data, data),
    archives,
    lastSuccess: now(),
    coverage: clipCoverage(data),
  });
}
function emptyLabel(record, day) {
  if (!record.data) return "未取得";
  if (!record.coverage) return "取得データ内に予定なし（出力期間不明）";
  const [first, last] = record.coverage;
  return day < first || day > last
    ? "ICSの出力対象期間外"
    : "取得データ内に予定なし";
}
module.exports = { acquire, emptyLabel };
