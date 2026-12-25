// What the page says of a file, in the desk's language: its format, why it does not open, how big it is
// and what saving it does. The books, the tiers and the errors carry ids and values; the words are
// the catalog's.
import { DETECTED_IDS, FORMAT_IDS } from "./detect.js";
import { addressOf } from "./model.js";

/** @typedef {(id: string, params?: Record<string, string | number>) => string} T */

/** A format as the page names it: the catalog's word for the formats the app knows. */
export const formatText = (/** @type {T} */ t, /** @type {string} */ format) =>
  FORMAT_IDS[format] ? t(`format.${FORMAT_IDS[format]}`) : format;

/** What the first bytes say a file is. */
export const detectedText = (/** @type {T} */ t, /** @type {string} */ detected) =>
  DETECTED_IDS[detected] ? t(`detected.${DETECTED_IDS[detected]}`) : detected;

/** Why a file does not open, as the details view and the status line say it. */
export function reasonText(
  /** @type {T} */ t,
  /** @type {{ reason: string, why?: import("./errors.js").Why }} */ { reason, why },
) {
  if (!why?.id) return reason;
  if (why.id === "damaged")
    return t("reason.damaged", { format: t(`a.${FORMAT_IDS[why.format ?? ""] ?? "spreadsheet"}`) });
  if (why.id === "notText") {
    const id = DETECTED_IDS[why.detected ?? ""];
    const what = why.detected === "Binary data" ? t("a.binary") : t(`a.${id}`);
    return t("reason.notText", { what, kind: t(why.ext === "tsv" ? "kind.tsv" : "kind.csv") });
  }
  return t(`reason.${why.id}`);
}

/**
 * Why a file shows only its details, over what the reader said of it.
 * @param {T} t
 * @param {import("./book.js").Details} book
 * @returns {import("@endue-ai/ui").ErrorPanel}
 */
export const detailsPanel = (t, book) => ({
  ...{ title: t("details.title"), cause: reasonText(t, book), tone: "warning" },
  details: book.cause,
});

/** The line under a file's name: its format, and what else is worth saying of it. */
export function detailText(/** @type {T} */ t, /** @type {import("./book.js").Sheets} */ book) {
  const parts = [formatText(t, book.format)];
  if (book.delimiter && book.encoding)
    parts.push(
      t("detail.csv", { encoding: book.encoding, delimiter: t(`delimiter.${book.delimiter}`) }),
    );
  else if (book.hidden) parts.push(t("detail.hidden", { count: book.hidden }));
  else if (book.detail) parts.push(book.detail);
  return parts.filter(Boolean).join(" · ");
}

/** "17 bytes", "3.2 KB", "1.5 MB". */
export function sizeText(
  /** @type {T} */ t,
  /** @type {string} */ language,
  /** @type {number} */ bytes,
) {
  if (bytes < 1024) return t("size.bytes", { count: bytes });
  const units = ["KB", "MB", "GB"];
  let n = bytes / 1024;
  let unit = 0;
  while (n >= 1024 && unit < units.length - 1) {
    n /= 1024;
    unit++;
  }
  const value = n.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${value} ${units[unit]}`;
}

/** What the tier of an open file says, and what saving it answers with when it cannot. */
export function tierWords(
  /** @type {T} */ t,
  /** @type {string} */ name,
  /** @type {import("./save.js").Tier} */ { tier, format, encoding, why },
) {
  const lossless = tier === "lossless";
  const encoded = encoding ?? t("encoding.unknown");
  const detail =
    why === "encoding"
      ? t("tier.encoding", { encoding: encoded })
      : t(lossless ? "tier.lossless.detail" : "tier.readOnly.detail");
  const refusal =
    why === "encoding"
      ? t("tier.encodingRefusal", { name, encoding: encoded })
      : format
        ? t("tier.refusalFormat", { format })
        : t("tier.refusalName", { name });
  return { label: t(lossless ? "tier.lossless" : "tier.readOnly"), detail, refusal };
}

/** What the status line says once a file is open. @returns {import("@endue-ai/ui").Status} */
export function summary(
  /** @type {T} */ t,
  /** @type {import("./sheets.js").Shown & { notice?: { id: string, name: string } }} */ {
    name,
    book,
    notice,
  },
) {
  if (notice) {
    const text = t(notice.id, { name: notice.name });
    return notice.id === "notice.lost" ? { text } : text;
  }
  if (book.kind === "details") return reasonText(t, book);
  if (book.kind === "link") return t("summary.link", { name });
  return t("summary.opened", { name, count: book.sheets.length });
}

/** Why a cell of an open file cannot be edited. */
export function refusal(
  /** @type {T} */ t,
  /** @type {import("./sheets.js").Held} */ file,
  /** @type {number} */ r,
  /** @type {number} */ c,
) {
  if (file.doc) return t("refusal.outside", { address: addressOf(r, c), name: file.name });
  const words = tierWords(t, file.name, file.tier);
  return file.tier.why ? words.detail : words.refusal;
}

/** The page's own words: the elements that name their message, and the corner of the grid. */
export function fill(/** @type {Document} */ doc, /** @type {T} */ t) {
  const each = (
    /** @type {string} */ name,
    /** @type {(el: Element, text: string) => void} */ set,
  ) => {
    for (const el of doc.querySelectorAll(`[data-${name}]`))
      set(el, shortcut(t(/** @type {HTMLElement} */ (el).dataset[name] ?? "")));
  };
  each("t", (el, text) => {
    el.textContent = text;
  });
  each("label", (el, text) => el.setAttribute("aria-label", text));
  each("title", (el, text) => el.setAttribute("title", text));
  each("example", (el, text) => el.setAttribute("placeholder", text));
  doc.querySelector(".corner")?.setAttribute("aria-label", t("grid.corner"));
  doc.title = t("title");
}

/**
 * A shortcut hint in this computer's keys: the catalogs write Mod+, which is ⌘ on a Mac (with ⇧ for
 * Shift) and Ctrl+ elsewhere. A text without Mod+ comes back as it is.
 * @param {string} text
 * @param {string} [platform] navigator.platform
 */
export function shortcut(text, platform = globalThis.navigator?.platform ?? "") {
  if (!text.includes("Mod+")) return text;
  if (!/^(Mac|iPhone|iPad)/.test(platform)) return text.replaceAll("Mod+", "Ctrl+");
  return text.replaceAll("Mod+Shift+", "⇧⌘").replaceAll("Mod+", "⌘");
}
