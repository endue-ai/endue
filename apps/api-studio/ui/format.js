// Numbers and words for people: sizes, durations, times ago, and the reason phrase of a status
// (HTTP/2 and later send none, so the studio says it itself).

import { date, language, number, t } from "./words.js";

const REASONS = /** @type {Record<number, string>} */ ({
  100: "Continue",
  101: "Switching Protocols",
  200: "OK",
  201: "Created",
  202: "Accepted",
  203: "Non-Authoritative Information",
  204: "No Content",
  205: "Reset Content",
  206: "Partial Content",
  207: "Multi-Status",
  300: "Multiple Choices",
  301: "Moved Permanently",
  302: "Found",
  303: "See Other",
  304: "Not Modified",
  307: "Temporary Redirect",
  308: "Permanent Redirect",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  407: "Proxy Authentication Required",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  418: "I'm a teapot",
  422: "Unprocessable Content",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
});

/** The standard reason phrase of a status code, or "" for one without. @param {number} status */
export function reasonOf(status) {
  return REASONS[status] ?? "";
}

/** The class a status is coloured by: info, ok, redirect, client, server or none. @param {number} status */
export function statusClass(status) {
  if (!status) return "none";
  if (status < 200) return "info";
  if (status < 300) return "ok";
  if (status < 400) return "redirect";
  if (status < 500) return "client";
  return "server";
}

/** A number with so many digits after its point. @param {number} value @param {number} digits */
const fixed = (value, digits) =>
  number(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** A size in bytes as B, KB, MB or GB (1000-based, as networks count). @param {number} bytes */
export function bytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes;
  let unit = "B";
  for (const u of units) {
    if (value < 1000) break;
    value /= 1000;
    unit = u;
  }
  return `${fixed(value, value < 10 ? 2 : value < 100 ? 1 : 0)} ${unit}`;
}

/** A duration in milliseconds as ms or s. @param {number} ms */
export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1) return `${fixed(ms, 2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${fixed(ms / 1000, ms < 10_000 ? 2 : 1)} s`;
  const m = Math.floor(ms / 60_000);
  return `${m} min ${Math.round((ms % 60_000) / 1000)} s`;
}

/** A day by its distance from today: "yesterday", "4 days ago". @param {number} days */
const dayAway = (days) =>
  new Intl.RelativeTimeFormat(language(), { numeric: "auto" }).format(days, "day");

/** How long ago a time was, in a few words. @param {number} at @param {number} [now] */
export function ago(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 10) return t("time.now");
  if (s < 60) return t("time.seconds", { count: s });
  const m = Math.round(s / 60);
  if (m < 60) return t("time.minutes", { count: m });
  const h = Math.round(m / 60);
  if (h < 24) return t("time.hours", { count: h });
  return dayAway(-Math.round(h / 24));
}

/** A day heading for a history list: Today, Yesterday, or the date. @param {number} at @param {number} [now] */
export function dayOf(at, now = Date.now()) {
  const day = (/** @type {number} */ time) => new Date(time).toDateString();
  const away = [now, now - 86_400_000].findIndex((time) => day(time) === day(at));
  if (away < 0) return date(at, { weekday: "short", month: "short", day: "numeric" });
  const name = dayAway(-away);
  return name.charAt(0).toLocaleUpperCase(language()) + name.slice(1);
}

/** A clock time, hours and minutes (and seconds when asked). @param {number} at */
export function clock(at, seconds = false) {
  return date(at, {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
}

/** The kind of a content type, for choosing a viewer: json, xml, html, image, text or binary. @param {string} type */
export function contentKind(type) {
  const low = type.toLowerCase();
  if (/[/+]json\b/.test(low) || low.includes("javascript")) return "json";
  if (low.includes("html")) return "html";
  if (/[/+]xml\b/.test(low)) return "xml";
  if (low.startsWith("image/")) return "image";
  if (
    low.startsWith("text/") ||
    low.includes("csv") ||
    low.includes("yaml") ||
    low.includes("x-www-form-urlencoded")
  )
    return "text";
  if (low === "") return "unknown";
  return "binary";
}
