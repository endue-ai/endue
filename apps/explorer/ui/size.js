// Shared file size formatting for the tree and preview: the number in the desk's language, the unit as is.
import { lang } from "./words.js";

const number = (/** @type {number} */ value, /** @type {number} */ digits) =>
  new Intl.NumberFormat(lang(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(value);

export const sizeOf = (/** @type {number} */ bytes) => {
  if (bytes < 1024) return `${number(bytes, 0)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${number(value, value < 10 ? 1 : 0)} ${units[unit]}`;
};
