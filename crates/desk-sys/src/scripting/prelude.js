// biome-ignore-all lint/correctness/noUnusedVariables: the desk joins the prelude, the app's helpers and the script into one source, and osascript calls run.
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
  const number = typeof e?.errorNumber === "number" ? e.errorNumber : undefined;
  const code = e?.code || (number !== undefined && CODES[String(number)]) || "failed";
  const message = String(e?.message || e);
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

/** A date as RFC 3339 text, null when it is none. */
function iso(value) {
  const date = value instanceof Date ? value : value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

/** The date `text` names, for the param `name`. */
function when(text, name) {
  const date = new Date(String(text));
  if (Number.isNaN(date.getTime())) throw coded("invalid", `${name} is not a date: ${text}`);
  return date;
}

/** The indexes of `dates`, the newest first. */
function newestFirst(dates) {
  const time = (d) => (d instanceof Date ? d.getTime() : Date.parse(d) || 0);
  return dates.map((_, i) => i).sort((a, b) => time(dates[b]) - time(dates[a]));
}
