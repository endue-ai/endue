// Her line on the island as it reads, not as it is written: a list item is a bullet, **bold**,
// *italic* and `code` are drawn as such, a heading is bold, a link is its words, and a rule or a
// fence mark is left out. Built of nodes, never of HTML, so nothing in her line runs as markup.

import { lineParts } from "./hud-text.js";

/** @typedef {{ text: string, strong?: boolean, em?: boolean, code?: boolean }} Run */
/** @typedef {{ mark: string, runs: Run[] }} Block */

const ITEM = /^\s*(?:[-*+•]|(\d{1,3})[.)])\s+/;
const HEADING = /^\s*#{1,6}\s+/;
const QUOTE = /^\s*>\s?/;
const RULE = /^\s*(?:[-*_]\s*){3,}$/;
const FENCE = /^\s*(?:```|~~~)/;
/** `code`, **bold** or __bold__, *italic* or _italic_, and [words](address), in that order. */
const INLINE =
  /`([^`]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|\*(?=\S)([^*]+?)(?<=\S)\*|(?<![\p{L}\p{N}_])_(?=\S)([^_]+?)(?<=\S)_(?![\p{L}\p{N}_])|\[([^\]]+)\]\([^)\s]+\)/gu;

/**
 * The runs of one line: plain words, and the words marked bold, italic or as code.
 * @param {string} line
 * @param {boolean} [strong]
 * @returns {Run[]}
 */
export function inlineRuns(line, strong = false) {
  /** @type {Run[]} */
  const runs = [];
  const plain = (text) => text && runs.push(strong ? { text, strong } : { text });
  let at = 0;
  for (const m of line.matchAll(INLINE)) {
    const index = m.index ?? 0;
    plain(line.slice(at, index));
    at = index + m[0].length;
    if (m[1] !== undefined) runs.push({ text: m[1], code: true });
    else if (m[2] !== undefined || m[3] !== undefined) {
      for (const run of inlineRuns(m[2] ?? m[3] ?? "", true)) runs.push(run);
    } else if (m[4] !== undefined || m[5] !== undefined) {
      for (const run of inlineRuns(m[4] ?? m[5] ?? "", strong)) runs.push({ ...run, em: true });
    } else for (const run of inlineRuns(m[6] ?? "", strong)) runs.push(run);
  }
  plain(line.slice(at));
  return runs;
}

/**
 * Her line in blocks: one for each line that says something, a list item marked with its bullet
 * or its number.
 * @param {string} text
 * @returns {Block[]}
 */
export function mdBlocks(text) {
  /** @type {Block[]} */
  const blocks = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || RULE.test(raw) || FENCE.test(raw)) continue;
    let line = raw.replace(QUOTE, "");
    const heading = HEADING.test(line);
    line = line.replace(HEADING, "");
    const item = ITEM.exec(line);
    const mark = item ? (item[1] ? `${item[1]}.` : "•") : "";
    if (item) line = line.slice(item[0].length);
    const runs = inlineRuns(line.trim(), heading);
    if (runs.length) blocks.push({ mark, runs });
  }
  return blocks;
}

/**
 * Draw `text` into `el`: each block on a line of its own where the line wraps (`whole`), else
 * one after another; the number to say set apart while she waits for it (`lineParts`).
 * @param {Document} doc
 * @param {HTMLElement} el
 * @param {string} text
 * @param {string} ring
 * @param {boolean} whole
 * @param {number} [code] the number to say, where the desk says which it is
 */
export function drawMarkdown(doc, el, text, ring, whole, code) {
  /** @type {Node[]} */
  const nodes = [];
  for (const [i, block] of mdBlocks(text).entries()) {
    if (i > 0) nodes.push(doc.createTextNode(whole ? "\n" : " "));
    if (block.mark) {
      const mark = doc.createElement("span");
      mark.className = "md-mark";
      mark.textContent = `${block.mark} `;
      nodes.push(mark);
    }
    for (const run of block.runs) nodes.push(...runNodes(doc, run, ring, code));
  }
  el.replaceChildren(...nodes);
}

/**
 * @param {Document} doc
 * @param {Run} run
 * @param {string} ring
 * @param {number} [code]
 * @returns {Node[]}
 */
function runNodes(doc, run, ring, code) {
  if (run.code) {
    const code = doc.createElement("code");
    code.className = "md-code";
    code.textContent = run.text;
    return [code];
  }
  const parts = lineParts(run.text, ring, code).map((part) => {
    if (!part.code) return doc.createTextNode(part.text);
    const number = doc.createElement("b");
    number.className = "code";
    number.textContent = part.text;
    return number;
  });
  if (!run.strong && !run.em) return parts;
  const outer = doc.createElement(run.strong ? "strong" : "em");
  if (run.strong && run.em) {
    const inner = doc.createElement("em");
    inner.append(...parts);
    outer.append(inner);
  } else outer.append(...parts);
  return [outer];
}
