const { parseCalendar, entriesForDay } = require("./calendar");

const testUrl =
  "https://raw.githubusercontent.com/kewisch/ical.js/main/samples/only_dtstart_date.ics";

function resultFor(body) {
  try {
    return entriesForDay(parseCalendar(body), "2012-06-30").length === 1
      ? "成功（1件）"
      : "件数不一致";
  } catch {
    return "ICS解析失敗";
  }
}

async function probeHttps({ nativeRead, requestInternet, request = fetch }) {
  async function checkNative() {
    try {
      return resultFor(await nativeRead(testUrl));
    } catch (error) {
      const code = error?.code;
      return typeof code === "string" &&
        /^ICS_(URL|DNS|CONNECT|TLS|PERMISSION|HTTP(?:_[1-5]\d{2})?|BODY|BRIDGE|TIMEOUT|CONNECT_ERROR|ROUTE|NETWORK_POLICY)$/.test(
          code,
        )
        ? code
        : "失敗（詳細なし）";
    }
  }
  const before = await checkNative();
  let allowed = false;
  try {
    allowed = await requestInternet();
  } catch {}
  if (!allowed)
    return { before, permission: "未許可", after: "未測定", js: "未測定" };

  const after = await checkNative();
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 10000);
  try {
    const response = await request(testUrl, {
      signal: abort.signal,
      credentials: "omit",
    });
    const js = response.ok
      ? resultFor(await response.text())
      : "HTTP " + Number(response.status);
    return { before, permission: "許可", after, js };
  } catch {
    return {
      before,
      permission: "許可",
      after,
      js: abort.signal.aborted ? "時間切れ" : "通信失敗",
    };
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { probeHttps };
