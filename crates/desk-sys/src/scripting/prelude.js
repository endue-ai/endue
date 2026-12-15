// The start of every one of the desk's app scripts (ADR 0765), run by osascript as JavaScript for
// Automation. `run` takes the params as one JSON argument, calls the script's own `main` and
// answers one line of JSON: `{"ok": answer}`, or `{"error": {"code", "message"}}` with the reason in
// words. An Apple Event error keeps its number's meaning: -1743 denied, -1744 not asked, -600 and
// -609 the app is not running, -1728 and -1719 not found.

const CODES = {
  "-1743": "denied",
  "-1744": "not-asked",
  "-600": "not-running",
  "-609": "not-running",
  "-1728": "not-found",
  "-1719": "not-found",
  "-2700": "not-found",
  "-1712": "timeout",
  "-128": "cancelled",
};

function run(argv) {
  let answer;
  try {
    const params = argv.length > 0 && argv[0] ? JSON.parse(argv[0]) : {};
    answer = { ok: main(params) };
  } catch (e) {
    answer = { error: failure(e) };
  }
  return JSON.stringify(answer);
}

/** The failure a thrown error reports. */
function failure(e) {
  const number = e && typeof e.errorNumber === "number" ? e.errorNumber : undefined;
  const code = (e && e.code) || (number !== undefined && CODES[String(number)]) || "failed";
  const message = String((e && e.message) || e);
  return number === undefined ? { code, message } : { code, number, message };
}

/** An error with the desk's own code. */
function coded(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/** The app with `bundle` id, only while it runs: a read never launches an app. */
function running(bundle, name) {
  const app = Application(bundle);
  if (!app.running()) throw coded("not-running", `${name} is not open`);
  return app;
}

/** A whole number from 1 to `most`, `fallback` when absent. */
function count(value, fallback, most) {
  if (value === undefined || value === null) return fallback;
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) throw coded("invalid", `${value} is not a count`);
  return Math.min(n, most);
}

/** `text` cut to at most `most` characters, and whether it was cut. */
function clip(text, most) {
  const whole = text === undefined || text === null ? "" : String(text);
  return whole.length > most
    ? { text: whole.slice(0, most), cut: true }
    : { text: whole, cut: false };
}

/** What a property answers, or `fallback` when the app cannot answer it. */
function maybe(read, fallback) {
  try {
    const value = read();
    return value === undefined ? fallback : value;
  } catch (e) {
    return fallback;
  }
}
