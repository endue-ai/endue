// The app's words (PG-108, ADR 0366): every string its views show a person, by a named key of one
// catalog per language, a folder of parts here (`<language>/<part>.json`, the format of ADR 0250).
// English comes with the module; another language's parts are read when the desk speaks it
// (loadLanguage), and a key they lack reads in English. `t` fills a message's `{name}`s, picks a
// plural form by `count` (Intl.PluralRules), and writes the count, as `number` writes any quantity,
// in the language's way (Intl.NumberFormat). A message from the server is never looked up: `server`
// shows it as the server sent it, marked as the server's words. A value in a result is data, never
// formatted here (NF-10).

import agents from "./agents.json" with { type: "json" };
import administration from "./en/administration.json" with { type: "json" };
import backup from "./en/backup.json" with { type: "json" };
import commands from "./en/commands.json" with { type: "json" };
import connections from "./en/connections.json" with { type: "json" };
import data from "./en/data.json" with { type: "json" };
import diagram from "./en/diagram.json" with { type: "json" };
import drivers from "./en/drivers.json" with { type: "json" };
import editor from "./en/editor.json" with { type: "json" };
import features from "./en/features.json" with { type: "json" };
import integrations from "./en/integrations.json" with { type: "json" };
import main from "./en/main.json" with { type: "json" };
import monitoring from "./en/monitoring.json" with { type: "json" };
import objects from "./en/objects.json" with { type: "json" };
import overview from "./en/overview.json" with { type: "json" };
import privileges from "./en/privileges.json" with { type: "json" };
import results from "./en/results.json" with { type: "json" };
import schema from "./en/schema.json" with { type: "json" };
import search from "./en/search.json" with { type: "json" };
import sessions from "./en/sessions.json" with { type: "json" };
import transfer from "./en/transfer.json" with { type: "json" };
import workspace from "./en/workspace.json" with { type: "json" };

/**
 * @typedef {string | { zero?: string, one?: string, two?: string, few?: string, many?: string, other: string }} Message
 * @typedef {Record<string, Message>} Catalog
 * @typedef {Record<string, string | number | Node | undefined>} Params
 */

/** This folder, where each language's is (a bundler leaves a variable base as it is). */
const HERE = import.meta.url;
/** English by part: a part is a file of each language's folder. */
const PARTS = /** @type {Record<string, Catalog>} */ ({
  main,
  administration,
  commands,
  connections,
  data,
  drivers,
  editor,
  features,
  integrations,
  monitoring,
  objects,
  privileges,
  results,
  schema,
  transfer,
  backup,
  diagram,
  overview,
  search,
  sessions,
  workspace,
});
/** English, every other language's fallback, with what an agent or a brain reads: that is English only. */
const ENGLISH = /** @type {Catalog} */ (Object.assign({}, agents, ...Object.values(PARTS)));
/** The language in force, and its catalog when it is not English. */
let language = "en";
/** @type {Catalog} */
let own = {};
/** The language asked for last: one whose files come in after it was replaced is dropped. */
let asked = "en";
const listeners = new Set();

/** The language in force, a BCP 47 tag the desk handed the app (`en`, `ko`). */
export const languageOf = () => language;

/** The language in force with its own catalog, as a worker takes it (workers.js). */
export const spoken = () => ({ language, catalog: own });

/** The catalog of `lang` is in, or English when it has none: what `t` reads from now on. */
export function useLanguage(
  /** @type {string} */ lang,
  /** @type {Catalog | undefined} */ catalog,
) {
  language = lang || "en";
  asked = language;
  own = language === "en" || !catalog ? {} : catalog;
  for (const listener of [...listeners]) listener(language);
}

/** Hear each change of language; the function stops it. */
export function onLanguage(/** @type {(lang: string) => void} */ listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** @param {URL} url */
const fetched = async (url) => {
  const answer = await fetch(url);
  return answer.ok ? answer.json() : undefined;
};

/**
 * Bring the parts of `lang` from its folder, all at once, and use them: a part that does not come
 * reads in English, and English itself is here already. `load` reads a JSON file by its URL.
 */
export async function loadLanguage(
  /** @type {string} */ lang,
  /** @type {(url: URL) => Promise<unknown>} */ load = fetched,
) {
  asked = lang;
  const names = lang === "en" ? [] : Object.keys(PARTS);
  const parts = await Promise.all(
    names.map((name) => load(new URL(`./${lang}/${name}.json`, HERE)).catch(() => undefined)),
  );
  if (asked === lang) useLanguage(lang, Object.assign({}, ...parts));
}

/** @type {Map<string, Intl.PluralRules>} */
const rules = new Map();
/** @type {Map<string, Intl.NumberFormat>} */
const numbers = new Map();

/** A quantity in the language's way: `1,234` in English. */
export function number(
  /** @type {number} */ n,
  /** @type {Intl.NumberFormatOptions} */ options = {},
  lang = language,
) {
  const id = `${lang}|${JSON.stringify(options)}`;
  let format = numbers.get(id);
  if (!format) {
    format = new Intl.NumberFormat(lang, options);
    numbers.set(id, format);
  }
  return format.format(n);
}

/** @type {Map<string, Intl.DateTimeFormat>} */
const clocks = new Map();

/**
 * A moment's parts in the language's digits, two of them for each but the year, on the 24-hour
 * clock: what the catalog's `format.*` patterns place.
 */
function parts(/** @type {Date} */ at) {
  let format = clocks.get(language);
  if (!format) {
    format = new Intl.DateTimeFormat(language, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    clocks.set(language, format);
  }
  /** @type {Record<string, string>} */
  const out = {};
  for (const part of format.formatToParts(at))
    if (part.type !== "literal") out[part.type] = part.value;
  return out;
}

/** A moment's time of day in the language's way (`format.time`, `14:05`; `14:05:09` with seconds). */
export const clock = (/** @type {Date} */ at, seconds = false) =>
  t(seconds ? "format.timeSeconds" : "format.time", parts(at));

/** Names as one phrase in the language's way: `a and b`, `a, b, and c`; `or` for a disjunction. */
export const listed = (
  /** @type {string[]} */ names,
  /** @type {"conjunction" | "disjunction"} */ type = "conjunction",
) => new Intl.ListFormat(language, { type }).format(names);

/** A moment's day in the language's way (`format.date`, `2026-11-20`). */
export const day = (/** @type {Date} */ at) => t("format.date", parts(at));

/** The form of `message` that `count` picks in `lang`, or `other`. */
function form(
  /** @type {Message} */ message,
  /** @type {string} */ lang,
  /** @type {unknown} */ count,
) {
  if (typeof message === "string") return message;
  if (typeof count !== "number" || !Number.isFinite(count)) return message.other;
  let rule = rules.get(lang);
  if (!rule) {
    rule = new Intl.PluralRules(lang);
    rules.set(lang, rule);
  }
  return message[rule.select(count)] ?? message.other;
}

/** The message `key` as written in `lang`, the one in force or English; else English; else the key. */
function raw(
  /** @type {string} */ key,
  /** @type {Params | undefined} */ params,
  /** @type {string} */ lang,
) {
  const mine = lang === "en" ? undefined : own[key];
  if (mine !== undefined) return form(mine, lang, params?.count);
  const base = ENGLISH[key];
  return base === undefined ? key : form(base, "en", params?.count);
}

/** A parameter as text: a number is a quantity in the language's way, a count among them. */
const shown = (/** @type {Params[string]} */ value, /** @type {string} */ lang) =>
  value === undefined
    ? ""
    : typeof value === "number"
      ? number(value, {}, lang)
      : typeof value === "string"
        ? value
        : (value.textContent ?? "");

const worded = (
  /** @type {string} */ key,
  /** @type {Params} */ params,
  /** @type {string} */ lang,
) => raw(key, params, lang).replace(/\{(\w+)\}/g, (_, name) => shown(params[name], lang));

/**
 * The words of `key`, each `{name}` replaced by its parameter (a number in the language's way, an
 * absent one by nothing), the plural form picked by `count`.
 */
export function t(/** @type {string} */ key, /** @type {Params} */ params = {}) {
  const text = worded(key, params, language);
  given.delete(text);
  given.set(text, { key, params });
  if (given.size > GIVEN_MAX) given.delete(given.keys().next().value ?? "");
  return text;
}

/** The words of `key` in English, for an agent or a brain, whatever the desk speaks. */
export const english = (/** @type {string} */ key, /** @type {Params} */ params = {}) =>
  worded(key, params, "en");

/**
 * The texts `t` gave out, the latest last: how each is said again in another language.
 * @type {Map<string, { key: string, params: Params }>}
 */
const given = new Map();
const GIVEN_MAX = 5_000;

/** The parameters that are a thing's name or a key's, whatever message reads the same. */
const NAMES = new Set(["key", "chord", "name", "schema", "table", "column", "path"]);

/** A text `t` gave out as `lang` says it (a parameter may be one, too); undefined for another. */
function said(/** @type {string} */ text, /** @type {string} */ lang) {
  const { key, params = {} } = given.get(text) ?? {};
  if (key === undefined) return undefined;
  /** @type {Params} */
  const own = {};
  for (const [name, value] of Object.entries(params))
    own[name] =
      typeof value === "string" && value !== text && !NAMES.has(name)
        ? (said(value, lang) ?? value)
        : value;
  return lang === language ? t(key, own) : worded(key, own, lang);
}

/** A text `t` gave out, or texts joined by " · ", in the language in force now; undefined for any other. */
export function again(/** @type {string} */ text) {
  const whole = said(text, language);
  if (whole !== undefined || !text.includes(" · ")) return whole;
  const parts = text.split(" · ");
  const words = parts.map((part) => said(part, language));
  return words.some((word) => word !== undefined)
    ? words.map((word, i) => word ?? parts[i]).join(" · ")
    : undefined;
}

/** A text as an agent reads it: one `t` gave out in English, any other as it is. */
export const inEnglish = (/** @type {string} */ text) => said(text, "en") ?? text;

/**
 * The words of `key` as nodes, for a message that holds a node (`server`'s words, a link): the text
 * around each `{name}` as text, a node parameter as itself.
 */
export function nodes(/** @type {string} */ key, /** @type {Params} */ params = {}) {
  /** @type {(string | Node)[]} */
  const out = [];
  const text = raw(key, params, language);
  let last = 0;
  for (const m of text.matchAll(/\{(\w+)\}/g)) {
    out.push(text.slice(last, m.index));
    const value = params[m[1] ?? ""];
    out.push(typeof value === "object" ? value : shown(value, language));
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter((part) => part !== "");
}

/**
 * What the server said, as it said it: never translated, marked as the server's words
 * (`data-words="server"`, and `translate="no"` so no page translation rewrites it).
 */
export function serverWords(/** @type {Document} */ doc, /** @type {string} */ text) {
  const span = doc.createElement("span");
  span.dataset.words = "server";
  span.setAttribute("translate", "no");
  span.textContent = text;
  return span;
}

/** Whether the catalogs know `key` (English is complete). */
export const has = (/** @type {string} */ key) => key in ENGLISH;

// In a worker: the page's language (workers.js), taken before the worker's own listener hears it.
if (typeof document === "undefined" && typeof globalThis.addEventListener === "function")
  globalThis.addEventListener("message", (event) => {
    const words = /** @type {MessageEvent} */ (event).data?.words;
    if (!words) return;
    event.stopImmediatePropagation();
    useLanguage(words.language, words.catalog);
  });
