// NOAA fractional-year approximation, evaluated at noon for central Tokyo.
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
function dailyDetails(key) {
  const year = Number(key.slice(0, 4));
  const dayMs = 86400000;
  const first = Date.UTC(year, 0, 1);
  const ordinal = (Date.parse(key) - first) / dayMs + 1;
  const days = (Date.UTC(year + 1, 0, 1) - first) / dayMs;
  const angle = (2 * Math.PI * (ordinal - 1)) / days;
  const equation = 229.18 * (0.000075 + 0.001868 * Math.cos(angle) -
    0.032077 * Math.sin(angle) - 0.014615 * Math.cos(2 * angle) -
    0.040849 * Math.sin(2 * angle));
  const declination = 0.006918 - 0.399912 * Math.cos(angle) +
    0.070257 * Math.sin(angle) - 0.006758 * Math.cos(2 * angle) +
    0.000907 * Math.sin(2 * angle) - 0.002697 * Math.cos(3 * angle) +
    0.00148 * Math.sin(3 * angle);
  const latitude = 35.68 * Math.PI / 180;
  const hourAngle = Math.acos(Math.cos(90.833 * Math.PI / 180) /
    (Math.cos(latitude) * Math.cos(declination)) -
    Math.tan(latitude) * Math.tan(declination));
  const noon = 720 + 9 * 60 - 4 * 139.76 - equation;
  const offset = hourAngle * 720 / Math.PI;
  return { ordinal, days, sunrise: noon - offset, sunset: noon + offset };
}
module.exports = { dailyDetails };
