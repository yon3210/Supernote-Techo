const defaultWorkHours = [540, 1080];

function validWorkHours(hours) {
  return (
    Array.isArray(hours) &&
    hours.length === 2 &&
    hours.every((minute) => Number.isInteger(minute) && minute % 30 === 0) &&
    hours[0] >= 0 &&
    hours[0] < hours[1] &&
    hours[1] <= 1440
  );
}

function nonWorkingShades(left, right, from, to, axis, settings = {}) {
  if (settings.shadeNonWorking === false) return [];
  const [start, end] = validWorkHours(settings.workHours)
    ? settings.workHours
    : defaultWorkHours;
  const intervals = [
    [from, Math.min(to, start)],
    [Math.max(from, end), to],
  ];
  return intervals
    .filter(([start, end]) => start < end)
    .map(([start, end]) => [left, axis(start), right, axis(end)]);
}

const workTimeLabel = (minute) =>
  String(Math.floor(minute / 60)).padStart(2, "0") +
  (minute % 60 ? ":30" : ":00");

module.exports = {
  defaultWorkHours,
  validWorkHours,
  nonWorkingShades,
  workTimeLabel,
};
