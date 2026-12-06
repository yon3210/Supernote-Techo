const { dateAt, shift } = require("./calendar");
const { monthWeeks, shiftMonth, weekOf, weekNoteKey } = require("./monthly");
const holidayData = require("./holiday-data.json");

const sourceIcons = {
  B1: "かばん",
  P2: "人型",
  H1: "家",
  M1: "メール",
  L1: "本",
  R1: "ハート",
  R2: "星",
  R3: "旗",
  R4: "四角",
  R5: "三角",
  R6: "ひし形",
  R7: "丸",
  R8: "チェック",
  R9: "プラス",
  R10: "音符",
  R11: "しおり",
};

function monthDays(day) {
  const first = monthWeeks(day)[0].monday;
  return Array.from({ length: 42 }, (_, i) => shift(first, i));
}
function jumpMonth(day, year, month) {
  return shiftMonth(
    day,
    (year - Number(day.slice(0, 4))) * 12 + month - Number(day.slice(5, 7)),
  );
}
function noteKeys(day) {
  return {
    month: day.slice(0, 5) + "M" + day.slice(5, 7),
    week: weekNoteKey(weekOf(day)),
    day,
  };
}
function dayAppearance(day, enabled) {
  const holiday = enabled ? holidayData[day] || "" : "";
  return {
    holiday,
    shaded: Boolean(holiday) || [0, 6].includes(dateAt(day).getDay()),
  };
}
function eventPreview(events) {
  const visible = events.length > 4 ? 3 : events.length;
  return {
    events: events.slice(0, visible),
    overflow: events.length - visible,
  };
}
module.exports = {
  dayAppearance,
  eventPreview,
  jumpMonth,
  monthDays,
  noteKeys,
  sourceIcons,
};
