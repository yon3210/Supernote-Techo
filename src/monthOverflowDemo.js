// Synthetic input for the isolated monthly review notebook.
const { parseCalendar } = require("./calendar");

function monthOverflowDemo(includeWeekend = false) {
  const titles = [
    "星空観察会のための望遠鏡と観察記録用紙の準備",
    "紙工作ABC-12345の色見本と材料を確認する",
    "配色見本",
    "模型展示",
    "片付け",
  ];
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Planner//Demo//JA",
  ];
  for (const [day, count] of [
    [15, 1],
    [16, 4],
    [17, 5],
    ...(includeWeekend
      ? [
          [19, 2],
          [20, 1],
        ]
      : []),
  ]) {
    for (let i = 0; i < count; i++) {
      const hour = String(9 + i).padStart(2, "0");
      lines.push(
        "BEGIN:VEVENT",
        "UID:demo-" + day + "-" + i + "@example.invalid",
        "DTSTAMP:20261201T000000Z",
        "DTSTART:202612" + day + "T" + hour + "0000",
        "DTEND:202612" + day + "T" + hour + "3000",
        "SUMMARY:" + titles[i],
        "END:VEVENT",
      );
    }
  }
  return parseCalendar([...lines, "END:VCALENDAR", ""].join("\r\n"));
}
module.exports = { monthOverflowDemo };
