// A small CommonMark subset for desk-markdown, without a DOM: headings, paragraphs, lists in lists,
// tasks, quotes, code, rules, GitHub's tables and a note's front matter; markdown-inline.ts reads what
// stands inside a line. Raw HTML is text; nothing here can produce a script, a handler, a style or a
// request.
import { type Inline, parseInline } from "./markdown-inline";

export type { Inline } from "./markdown-inline";

/** An item of a list: its words, then the blocks under it. `done` is a task's box, checked or not. */
export type Item = { done?: boolean; children: Inline[]; blocks: Block[] };
export type Align = "left" | "center" | "right" | "";

export type Block =
  | { kind: "heading"; level: number; children: Inline[] }
  | { kind: "paragraph"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "list"; ordered: boolean; start: number; items: Item[] }
  | { kind: "table"; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { kind: "rule" };

export const HEADING = /^( {0,3}#{1,6})\s+(.*)$/;
export const FENCE = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})/;
export const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const UNDERLINE = /^ {0,3}(=|-)\1{2,}[ \t]*$/;
const QUOTE = /^ {0,3}>[ \t]?/;
const ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])(\s+)(.*)$/;
export const TASK = /^\[([ xX])\](?:\s+|$)/;
const FRONT = /^[^\s:#-][^:]*:(\s|$)/;
/** How deep lists and quotes nest; what is deeper is text. */
const DEEPEST = 8;
/** How many columns further in a line belongs to the item above it. */
const INSIDE = 2;

/** The blocks of a Markdown source. */
export function parseBlocks(source: string): Block[] {
  const lines = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const front = frontMatter(lines);
  const blocks = front > 0 ? [code(lines.slice(1, front - 1))] : [];
  return blocks.concat(blocksOf(lines.slice(front), 0));
}

const code = (lines: string[]): Block => ({ kind: "code", text: lines.join("\n") });
const blank = (line: string | undefined) => line === undefined || line.trim() === "";

/** How many lines a note's front matter takes, its two `---` counted; 0 where there is none. */
function frontMatter(lines: string[]): number {
  if (lines[0]?.trimEnd() !== "---" || !FRONT.test(lines[1] ?? "")) return 0;
  const end = lines.findIndex((line, at) => at > 1 && /^(---|\.\.\.)\s*$/.test(line));
  return end + 1;
}

function blocksOf(lines: string[], depth: number): Block[] {
  const blocks: Block[] = [];
  let at = 0;
  while (at < lines.length) {
    const line = lines[at] as string;
    const fence = FENCE.exec(line);
    const [, marks, words = ""] = HEADING.exec(line) ?? [];
    if (blank(line)) at += 1;
    else if (marks !== undefined) {
      blocks.push({
        kind: "heading",
        level: marks.trim().length,
        children: parseInline(title(words)),
      });
      at += 1;
    } else if (fence) {
      const [, indent = "", opened = ""] = fence;
      const inside: string[] = [];
      // Code that nobody closed runs to the end.
      for (at += 1; at < lines.length && !closes(lines[at] as string, opened); at += 1)
        inside.push(dedent(lines[at] as string, indent.length));
      blocks.push(code(inside));
      at += 1;
    } else if (RULE.test(line)) {
      blocks.push({ kind: "rule" });
      at += 1;
    } else if (depth < DEEPEST && QUOTE.test(line)) {
      const quoted: string[] = [];
      while (QUOTE.test(lines[at] ?? "")) quoted.push((lines[at++] as string).replace(QUOTE, ""));
      blocks.push({ kind: "quote", blocks: blocksOf(quoted, depth + 1) });
    } else {
      const taken =
        (depth < DEEPEST ? listAt(lines, at, depth) : null) ??
        tableAt(lines, at) ??
        paragraphAt(lines, at, depth);
      blocks.push(taken.block);
      at = taken.next;
    }
  }
  return blocks;
}

type Taken = { block: Block; next: number };

/** The words of a heading without the marks that may close it: "# C#" keeps its own. */
export const title = (words: string) => words.replace(/(^|\s)#+\s*$/, "").trim();

/** Whether `line` closes the code that `fence` opened: as many of its marks or more, alone. */
export function closes(line: string, fence: string): boolean {
  const marks = line.trim();
  return marks.length >= fence.length && marks === (fence[0] as string).repeat(marks.length);
}

function paragraphAt(lines: string[], from: number, depth: number): Taken {
  const words = [(lines[from] as string).trim()];
  let at = from + 1;
  for (; at < lines.length; at += 1) {
    const line = lines[at] as string;
    const under = UNDERLINE.exec(line);
    if (under) {
      const level = under[1] === "=" ? 1 : 2;
      const children = parseInline(words.join(" "));
      return { block: { kind: "heading", level, children }, next: at + 1 };
    }
    if (starts(line, depth) || headAt(lines, at)) break;
    words.push(line.trim());
  }
  return { block: { kind: "paragraph", children: parseInline(words.join(" ")) }, next: at };
}

/** Whether `line` ends the paragraph above it. */
const starts = (line: string, depth: number) =>
  blank(line) ||
  HEADING.test(line) ||
  FENCE.test(line) ||
  RULE.test(line) ||
  (depth < DEEPEST && (QUOTE.test(line) || ITEM.test(line)));

type Marker = { column: number; words: number; ordered: boolean; start: number; text: string };

/** The marker of the list item `line` starts, by its columns, or null. */
function markerOf(line: string | undefined): Marker | null {
  const found = line === undefined || RULE.test(line) ? null : ITEM.exec(line);
  if (!found) return null;
  const [, indent = "", mark = "", gap = "", text = ""] = found;
  const column = columnsOf(indent);
  const words = column + mark.length + (gap.length > 4 ? 1 : gap.length);
  return { column, words, ordered: mark.length > 1, start: Number.parseInt(mark, 10) || 0, text };
}

function listAt(lines: string[], from: number, depth: number): Taken | null {
  const first = markerOf(lines[from]);
  if (!first) return null;
  const inside = first.column + INSIDE;
  const items: Item[] = [];
  let at = from;
  let marker: Marker | null = first;
  while (marker && marker.ordered === first.ordered && marker.column < inside) {
    // What is further in belongs to the item, over blank lines too.
    let end = at + 1;
    let next = end;
    for (; next < lines.length; next += 1) {
      const line = lines[next] as string;
      if (blank(line)) continue;
      if (indentOf(line) < inside) break;
      end = next + 1;
    }
    items.push(itemOf(marker, lines.slice(at + 1, end), depth));
    // So may a blank line stand between two items of one list.
    marker = markerOf(lines[next]);
    at = marker && marker.ordered === first.ordered && marker.column < inside ? next : end;
    if (at !== next) break;
  }
  const start = first.ordered ? first.start : 1;
  return { block: { kind: "list", ordered: first.ordered, start, items }, next: at };
}

function itemOf(marker: Marker, under: string[], depth: number): Item {
  const nearest = under.find((line) => !blank(line));
  const cut = Math.min(marker.words, nearest === undefined ? 0 : indentOf(nearest));
  const task = TASK.exec(marker.text);
  const text = task ? marker.text.slice(task[0].length) : marker.text;
  const blocks = blocksOf([text, ...under.map((line) => dedent(line, cut))], depth + 1);
  const [first] = blocks;
  const words = first?.kind === "paragraph" && !blank(text) ? first.children : [];
  const item: Item = { children: words, blocks: words.length > 0 ? blocks.slice(1) : blocks };
  if (task) item.done = task[1] !== " ";
  return item;
}

/** The head of the table that starts at `from` and the marks under it, or null: as many of each. */
function headAt(lines: string[], from: number): { head: string[]; marks: string[] } | null {
  const line = lines[from] as string;
  const under = lines[from + 1];
  if (!piped(line) || under === undefined || !delimits(under)) return null;
  const [head, marks] = [cellsOf(line), cellsOf(under)];
  return head.length === marks.length ? { head, marks } : null;
}

const piped = (line: string) => line.includes("|") && /(^|[^\\])(\\\\)*\|/.test(line);
/** Whether `line` can stand between a table's head and its rows: `| :-- | --: |`. */
export const delimits = (line: string) =>
  line.includes("-") && cellsOf(line).every((cell) => /^:?-+:?$/.test(cell));

function tableAt(lines: string[], from: number): Taken | null {
  const found = headAt(lines, from);
  if (!found) return null;
  const { head, marks } = found;
  const rows: Inline[][][] = [];
  let at = from + 2;
  for (; at < lines.length; at += 1) {
    const row = lines[at] as string;
    if (!piped(row) || starts(row, 0)) break;
    rows.push(cellsOf(row).slice(0, head.length).map(parseInline));
  }
  const align = marks.map((mark): Align => {
    const left = mark.startsWith(":");
    if (mark.endsWith(":") && mark.length > 1) return left ? "center" : "right";
    return left ? "left" : "";
  });
  return { block: { kind: "table", align, head: head.map(parseInline), rows }, next: at };
}

/** The cells of a table's row: what stands between its pipes, `\|` being one of the words. */
export function cellsOf(row: string): string[] {
  const text = row.trim();
  const cells: string[] = [];
  let cell = "";
  for (let at = text[0] === "|" ? 1 : 0; at < text.length; at += 1) {
    const char = text[at] as string;
    if (char === "\\" && text[at + 1] === "|") {
      cell += "|";
      at += 1;
    } else if (char === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  // The pipe that ends a row starts no cell of its own.
  if (cell.trim() !== "" || !/(^|[^\\])\|$/.test(text)) cells.push(cell.trim());
  return cells;
}

const columnsOf = (indent: string) => {
  let columns = 0;
  for (const char of indent) columns += char === "\t" ? 4 - (columns % 4) : 1;
  return columns;
};
const indentOf = (line: string) => columnsOf(/^[ \t]*/.exec(line)?.[0] ?? "");

/** `line` without its first `columns` of indentation, or what there is of it. */
function dedent(line: string, columns: number): string {
  const indent = /^[ \t]*/.exec(line)?.[0] ?? "";
  if (columns === 0 || indent === "") return line;
  return " ".repeat(Math.max(0, columnsOf(indent) - columns)) + line.slice(indent.length);
}
