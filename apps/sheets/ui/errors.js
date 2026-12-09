import { detect, formatOf, withArticle } from "./detect.js";
/** @typedef {import("./book.js").Details} Details */
/** @typedef {(reason: string, cause?: string, why?: Why) => Details} Say */
/** @typedef {{ id: string, [param: string]: string }} Why the reason as a message id and its values */
export const ENCRYPTED = "This workbook is encrypted.";
export const NO_WORKBOOK = "This ZIP archive holds no workbook.";
export const OLD_NUMBERS =
  "This is a Numbers document from 2009 or earlier, which Sheets cannot read.";
/** The English reasons that say the same whatever the file, and the message ids that word them. */
const FIXED = /** @type {Record<string, string>} */ ({
  [ENCRYPTED]: "encrypted",
  [NO_WORKBOOK]: "noWorkbook",
  [OLD_NUMBERS]: "oldNumbers",
  "This workbook has no sheets.": "noSheets",
  "The file is empty.": "empty",
  "This shortcut holds no address of a Google Sheets document.": "noAddress",
});

/** @param {Uint8Array} bytes @param {string} name @returns {Say} */
export const sayer = (bytes, name) => (reason, cause, why) => ({
  kind: "details",
  format: formatOf(name),
  detected: detect(bytes),
  reason,
  why: why ?? { id: FIXED[reason] ?? "" },
  ...(cause ? { cause } : {}),
});

/**
 * The details view for an error the parser threw.
 * @param {Uint8Array} bytes
 * @param {string} name
 * @param {unknown} error
 * @returns {Details}
 */
export function failure(bytes, name, error) {
  const say = sayer(bytes, name);
  const message = error instanceof Error ? error.message : String(error);
  if (/password|encrypt/iu.test(message)) return say(ENCRYPTED);
  if (/NUMBERS 0[89]/u.test(message)) return say(OLD_NUMBERS);
  if (/Could not find workbook|Unsupported ZIP file/u.test(message)) return say(NO_WORKBOOK);
  return say(damaged(name), message, damagedWhy(name));
}

export const damaged = (/** @type {string} */ name) =>
  `This file is damaged or is not ${withArticle(formatOf(name))}.`;

/** The reason `damaged` says, as a message id and its values. */
export const damagedWhy = (/** @type {string} */ name) => ({
  id: "damaged",
  format: formatOf(name),
});
