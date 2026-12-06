const { monthPaper } = require("./monthPaper");
const { weekPaper } = require("./weekPaper");
const { sheet } = require("./design");
const { monthWeeks, weekOf } = require("./monthly");

const LAYER = 1;
const LAYER_NAME = "予定（自動更新）";
const VERSION = 2;
const PAPER_VERSION = 1;

function pageDates({ day, kind }) {
  const week = kind === "week" ? weekOf(day).days : [];
  return kind === "month"
    ? [monthWeeks(day).flatMap(({ days }) => days)]
    : kind === "week"
      ? [week.slice(0, 5), week.slice(5)]
      : [[day]];
}

function scheduleInput(record, entries, empty) {
  const { day, kind } = record;
  const dates = pageDates(record);
  const days = dates.flat();
  const rows = entries.byDay ? entries.byDay(days) : days.map(entries);
  const data = new Map(days.map((date, i) => [date, rows[i]]));
  return {
    entries: (date) => data.get(date) ?? [],
    pages: dates.map((page) =>
      JSON.stringify([
        kind === "day" && !data.get(day).length ? (empty ?? "予定0件") : null,
        page.map((date) =>
          data
            .get(date)
            .map(({ title, start, end, allDay, calendarIcon }) => [
              title,
              start,
              end,
              !!allDay,
              calendarIcon ?? null,
            ]),
        ),
      ]),
    ),
  };
}

// Issue #6: rebuilds the drawing input from the page data scheduleInput produced
// (record.applied), so the schedule last applied can be redrawn exactly. Only the
// hashed fields are kept; they are all the layouts use.
function appliedInput(record, pages) {
  const data = new Map();
  let empty;
  pageDates(record).forEach((dates, page) => {
    const [message, rows] = JSON.parse(pages[page]);
    if (message != null) empty = message;
    dates.forEach((date, i) =>
      data.set(
        date,
        (rows[i] ?? []).map(([title, start, end, allDay, calendarIcon]) => ({
          title,
          start,
          end,
          allDay,
          ...(calendarIcon == null ? {} : { calendarIcon }),
        })),
      ),
    );
  });
  return { entries: (date) => data.get(date) ?? [], empty };
}

function scheduledLayout(record, page, entries, empty) {
  const { day, kind, range } = record;
  if (kind === "month") return monthPaper(day, entries);
  if (kind === "week") return weekPaper(day, entries, page === 1);
  const { width, height } = record.pages[0];
  return sheet(day, entries(day), width, height, range, { empty });
}

module.exports = {
  LAYER,
  LAYER_NAME,
  VERSION,
  PAPER_VERSION,
  scheduleInput,
  appliedInput,
  scheduledLayout,
};
