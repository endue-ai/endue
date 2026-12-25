// The parts of the surface that are not a page: the entries list (feed items, WARC records, MAFF
// pages), a link file's card, an OPML outline and a file's details. Each is built from text with
// textContent and attributes only: nothing here is parsed as markup.
import { reported } from "@endue-ai/ui";
import { externalUrl } from "./external.js";
import { speak, speakFailure } from "./spoken.js";

/**
 * @typedef {import("./formats.js").Entry} Entry
 * @typedef {import("./formats.js").Card} Card
 * @typedef {import("./formats.js").Outline} Outline
 * @typedef {import("./words.js").Words} Words
 */

/**
 * An element; `text` is the file's, or words that follow the desk's language.
 * @param {Document} doc @param {string} tag @param {string} [className] @param {string | (() => string)} [text]
 */
const el = (doc, tag, className, text) => {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (typeof text === "function") speak(node, text);
  else if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * The list of entries, one button each; Up and Down (Home, End) move between them and select.
 * @param {Document} doc @param {HTMLElement} list @param {Entry[]} entries @param {(index: number) => void} select
 * @param {Words} words
 */
export function renderEntries(doc, list, entries, select, words) {
  const buttons = entries.map((entry, index) => {
    const item = el(doc, "li");
    const button = /** @type {HTMLButtonElement} */ (el(doc, "button", "entry"));
    button.type = "button";
    button.dataset.index = String(index);
    const meta = () =>
      [words.date(entry.date), entry.author, entry.detail].filter(Boolean).join(" · ");
    button.append(
      el(doc, "span", "entry-title", entry.title ?? (() => words.t("entries.untitled"))),
    );
    if (meta()) button.append(el(doc, "span", "entry-meta", meta));
    button.addEventListener("click", () => select(index));
    item.append(button);
    return item;
  });
  list.replaceChildren(...buttons);
  list.onkeydown = (event) => {
    const keys = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity };
    const step = keys[/** @type {keyof typeof keys} */ (event.key)];
    const at = Number(/** @type {HTMLElement} */ (event.target).dataset?.index);
    if (step === undefined || Number.isNaN(at) || event.metaKey || event.ctrlKey || event.altKey)
      return;
    event.preventDefault();
    const next = Math.max(
      0,
      Math.min(
        entries.length - 1,
        Number.isFinite(step) ? at + step : step < 0 ? 0 : entries.length - 1,
      ),
    );
    select(next);
    /** @type {HTMLElement | null} */ (list.querySelector(`[data-index="${next}"]`))?.focus();
  };
}

/** Mark the selected entry. */
export function markEntry(/** @type {HTMLElement} */ list, /** @type {number} */ index) {
  for (const button of list.querySelectorAll("button.entry")) {
    const on = button.getAttribute("data-index") === String(index);
    button.setAttribute("aria-current", on ? "true" : "false");
  }
}

/**
 * A link file's card: its title, its target as selectable text, its fields, and a button that
 * opens a local target, or an http, https or mailto address in the browser or mail app.
 * @param {Document} doc @param {HTMLElement} section @param {Card} card
 * @param {{ open(path: string): void, external(url: string): void }} on @param {Words} words
 */
export function renderCard(doc, section, card, on, { t }) {
  const title = el(doc, "h2", "", card.title);
  title.id = "card-title";
  const parts = [title];
  // The target, as selectable text: the URL, the local path, or the first field (a Windows path).
  const target = card.url ?? card.path ?? card.fields[0]?.[1];
  if (target) parts.push(el(doc, "p", "desk-code is-wrap card-target", target));
  const list = el(doc, "dl", "fields");
  for (const [name, value] of card.fields)
    list.append(
      el(doc, "dt", "", () => t(`field.${name}`)),
      el(doc, "dd", "", value),
    );
  parts.push(list);
  const button = (/** @type {() => string} */ label, /** @type {() => void} */ click) => {
    const node = /** @type {HTMLButtonElement} */ (el(doc, "button", "open", label));
    node.type = "button";
    node.addEventListener("click", click);
    parts.push(node);
  };
  const url = externalUrl(card.url);
  if (card.path) {
    const path = card.path;
    const name = path.slice(path.lastIndexOf("/") + 1);
    button(
      () => t("card.open", { name }),
      () => on.open(path),
    );
  } else if (url)
    button(
      () => (url.startsWith("mailto:") ? t("card.mail") : t("card.browser")),
      () => on.external(url),
    );
  else if (card.url && !/^file:/i.test(card.url))
    parts.push(el(doc, "p", "note", () => t("card.scheme")));
  else if (!card.url && /^([A-Za-z]:\\|\\\\)/.test(target ?? ""))
    parts.push(el(doc, "p", "note", () => t("card.windows")));
  section.replaceChildren(...parts);
}

/** An OPML outline as nested lists, with each outline's feed and page addresses. */
export function renderOutline(
  /** @type {Document} */ doc,
  /** @type {HTMLElement} */ section,
  /** @type {string | undefined} */ title,
  /** @type {Outline[]} */ outlines,
  /** @type {Words} */ { t },
) {
  const url = (/** @type {() => string} */ text) => el(doc, "span", "outline-url", text);
  const list = (/** @type {Outline[]} */ items) => {
    const ul = el(doc, "ul");
    for (const item of items) {
      const li = el(doc, "li");
      const { feed, page } = item;
      li.append(el(doc, "span", "outline-text", item.text ?? (() => t("entries.untitled"))));
      if (feed) li.append(url(() => t("outline.feed", { url: feed })));
      if (page) li.append(url(() => t("outline.page", { url: page })));
      if (item.children.length) li.append(list(item.children));
      ul.append(li);
    }
    return ul;
  };
  const heading = el(doc, "h2", "", title || (() => t("view.outline")));
  section.replaceChildren(
    heading,
    outlines.length ? list(outlines) : el(doc, "p", "", () => t("outline.empty")),
  );
}

/** The details of a file Web cannot show: its name, size, detected format and why. */
export function renderDetails(
  /** @type {Document} */ doc,
  /** @type {HTMLElement} */ section,
  /** @type {Pick<import("./web.js").Shown, "name" | "size">} */ { name, size },
  /** @type {Extract<import("./formats.js").Model, { kind: "details" }>} */ { format, reason },
  /** @type {Words} */ { t, ...words },
) {
  const list = el(doc, "dl", "fields");
  list.append(
    el(doc, "dt", "", () => t("field.name")),
    el(doc, "dd", "", name),
    el(doc, "dt", "", () => t("field.size")),
    el(doc, "dd", "", () => words.size(size)),
    el(doc, "dt", "", () => t("field.format")),
    el(doc, "dd", "", () => words.format(format)),
  );
  const why = doc.createElement("div");
  // What a worker or a program said in its own words is for Details.
  const details = typeof reason === "string" ? undefined : reason.params.reason;
  speakFailure(why, () => ({
    ...reported(words.said(reason), t("details.title")),
    ...(details === undefined ? {} : { details: String(details) }),
  }));
  section.replaceChildren(why, list);
}
