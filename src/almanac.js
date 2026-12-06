const data = require("./almanac-data.json");
// Spring equinox (solar longitude 0°) first, Japanese seasonal names.
const terms =
  "春分 清明 穀雨 立夏 小満 芒種 夏至 小暑 大暑 立秋 処暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至 小寒 大寒 立春 雨水 啓蟄".split(
    " ",
  );
const pentads = (
  "雀始巣 桜始開 雷乃発声 玄鳥至 鴻雁北 虹始見 葭始生 霜止出苗 牡丹華 " +
  "蛙始鳴 蚯蚓出 竹笋生 蚕起食桑 紅花栄 麦秋至 螳螂生 腐草為蛍 梅子黄 " +
  "乃東枯 菖蒲華 半夏生 温風至 蓮始開 鷹乃学習 桐始結花 土潤溽暑 大雨時行 " +
  "涼風至 寒蝉鳴 蒙霧升 綿柎開 天地始粛 禾乃登 草露白 鶺鴒鳴 玄鳥去 " +
  "雷乃収声 蟄虫坏戸 水始涸 鴻雁来 菊花開 蟋蟀在戸 霜始降 霎時施 楓蔦黄 " +
  "山茶始開 地始凍 金盞香 虹蔵不見 朔風払葉 橘始黄 閉塞成冬 熊蟄穴 鱖魚群 " +
  "乃東生 麋角解 雪下出麦 芹乃栄 水泉動 雉始雊 款冬華 水沢腹堅 鶏始乳 " +
  "東風解凍 黄鶯睍睆 魚上氷 土脉潤起 霞始靆 草木萌動 蟄虫啓戸 桃始笑 菜虫化蝶"
).split(" ");
function almanac(key) {
  const day = Date.parse(key + "T00:00:00Z") / 86400000;
  if (!(day >= data.first && day < data.last)) return null;
  const noon = day * 86400000 + 3 * 3600000;
  const latest = (rows, match) => {
    let found;
    for (const row of rows) {
      if (!match(row)) break;
      found = row;
    }
    return found;
  };
  const [start, , month] = latest(data.moons, (m) => m[0] <= day);
  const [, instant] = latest(data.moons, (m) => m[1] <= noon);
  const [termDay, slot] = latest(data.seasons, (s) => s[0] <= day);
  return {
    term: termDay === day && slot % 3 === 0 ? terms[slot / 3] : "",
    moon: start === day ? "●" : data.fullMoons.includes(day) ? "○" : "",
    rokuyo: ["大安", "赤口", "先勝", "友引", "先負", "仏滅"][
      (Math.abs(month) + day - start + 1) % 6
    ],
    lunar:
      "旧" +
      (month < 0 ? "閏" : "") +
      Math.abs(month) +
      "月" +
      (day - start + 1) +
      "日",
    season: terms[Math.floor(slot / 3)] + "・" + pentads[slot],
    age: ((noon - instant) / 86400000).toFixed(1),
    angle: data.phases[day - data.first] / 10,
  };
}
module.exports = { almanac };
