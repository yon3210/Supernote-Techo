// Calendar rows shared by the Monthly view and the generated notebook.
const moment = require("moment-timezone");
const { dateAt, shift } = require("./calendar");

function weekOf(day) {
  const monday = shift(day, -((dateAt(day).getDay() + 6) % 7));
  const week = moment(monday, "YYYY-MM-DD", true);
  return {
    monday,
    isoYear: week.isoWeekYear(),
    isoWeek: week.isoWeek(),
    days: Array.from({ length: 7 }, (_, offset) => shift(monday, offset)),
  };
}

function monthWeeks(day) {
  dateAt(day);
  const month = day.slice(0, 7);
  const first = month + "-01";
  let monday = shift(first, -((dateAt(first).getDay() + 6) % 7));
  const weeks = [];
  do {
    weeks.push(weekOf(monday));
    monday = shift(monday, 7);
  } while (monday.startsWith(month));
  return weeks;
}

function shiftMonth(day, offset) {
  dateAt(day);
  return moment(day, "YYYY-MM-DD", true)
    .add(offset, "months")
    .format("YYYY-MM-DD");
}

function weekNoteKey(week) {
  return (
    week.monday.slice(0, 7) +
    ":" +
    week.isoYear +
    "-W" +
    String(week.isoWeek).padStart(2, "0")
  );
}

module.exports = { monthWeeks, shiftMonth, weekOf, weekNoteKey };
