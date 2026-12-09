// JSON Lines and NDJSON: one JSON value per line, each its own root. A bad line is flagged on its
// own and the lines after it still parse; blank lines are skipped.

import { lineStarts } from "../lines.js";
import { said } from "../said.js";
import { JsonParser } from "./json.js";

/**
 * @typedef {import("../tree.js").DataDoc} DataDoc
 * @typedef {import("../tree.js").DataNode} DataNode
 */

/**
 * @param {string} text
 * @returns {DataDoc}
 */
export function parseJsonLines(text) {
  const starts = lineStarts(text);
  const parser = new JsonParser(text, "json", { starts });
  parser.lex.last = said("json.endOfLine", "end of the line");
  /** @type {DataDoc} */
  const out = { roots: [], errors: [], warnings: [], secretRanges: [], rootLabel: "Line" };
  for (let i = 0; i < starts.length; i++) {
    const from = starts[i] ?? 0;
    let to = i + 1 < starts.length ? (starts[i + 1] ?? 0) - 1 : text.length;
    if (text.charCodeAt(to - 1) === 0x0d) to--;
    if (text.slice(from, to).trim() === "") continue;
    const doc = parser.parse(from, to);
    const root = doc.roots[0];
    const error = doc.errors[0];
    out.warnings?.push(...(doc.warnings ?? []));
    out.secretRanges?.push(...(doc.secretRanges ?? []));
    if (error) {
      out.errors.push(error);
      /** @type {DataNode} */
      const bad = {
        kind: "string",
        value: text.slice(from, to),
        line: i + 1,
        col: 1,
        error,
      };
      bad.from = from;
      bad.to = to;
      out.roots.push(bad);
    } else if (root) out.roots.push(root);
  }
  return out;
}
