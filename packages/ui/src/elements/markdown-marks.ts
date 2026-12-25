// Where the marks of one line of Markdown stand, for an editor that shows a person's text as
// desk-markdown will draw it. A line at a time: all it needs from the lines above it is the code it
// stands in.
import { type Span, spansOf } from "./markdown-inline";
import { closes, delimits, FENCE, HEADING, RULE, TASK } from "./markdown-parse";

/**
 * A stretch of a line. `mark` is syntax (`**`, `#`, `- [ ]`, a link's brackets), `address` where a link
 * or an image points, and the others are the words between.
 */
export type MarkdownMark = {
  from: number;
  to: number;
  kind: "mark" | "strong" | "em" | "strike" | "code" | "link" | "address";
};

/** One line: what it is, its marks (they nest, in no set order) and the `fence` for the line after. */
export type MarkdownLine = {
  kind: "text" | "heading" | "code";
  marks: MarkdownMark[];
  fence: string;
};

/** A quote's mark, or a list item's with its number: what other marks may follow in a line. */
const CONTAINER = /[ \t]*(>|(?:[-*+]|\d{1,9}[.)])(?=\s))\s?/y;
const CONTAINERS = 8;
const CLOSING = /\s#+\s*$/;

/**
 * The marks of `line`. `fence` is what the line above it answered: "" where no code is open, as before
 * the first line of a text.
 */
export function markdownMarks(line: string, fence = ""): MarkdownLine {
  const marks: MarkdownMark[] = [];
  const quoted = fence.startsWith(">");
  const inside = quoted ? line.replace(/^\s*>/, "") : line;
  // Code in a quote ends with the quote.
  if (fence !== "" && !(quoted && inside === line)) {
    const end = closes(inside, quoted ? fence.slice(1) : fence);
    if (end) marks.push({ from: 0, to: line.length, kind: "mark" });
    return { kind: "code", marks, fence: end ? "" : fence };
  }
  let at = 0;
  let quote = false;
  const mark = (from: number, to: number) => marks.push({ from, to, kind: "mark" });
  for (let count = 0; count < CONTAINERS; count += 1) {
    const rest = line.slice(at);
    if (RULE.test(rest) || (rest.includes("|") && delimits(rest))) {
      mark(at, line.length);
      return { kind: "text", marks, fence: "" };
    }
    CONTAINER.lastIndex = at;
    const found = CONTAINER.exec(line);
    if (!found) break;
    at = CONTAINER.lastIndex;
    mark(at - found[0].trimStart().length, at);
    if (found[1] === ">") quote = true;
    const task = TASK.exec(line.slice(at));
    if (found[1] !== ">" && task) {
      mark(at, at + 3);
      at += task[0].length;
      break;
    }
  }
  at += /^\s*/.exec(line.slice(at))?.[0].length ?? 0;
  const rest = line.slice(at);
  const [, , opened] = FENCE.exec(rest) ?? [];
  if (opened !== undefined) {
    mark(at, line.length);
    return { kind: "code", marks, fence: quote ? `>${opened}` : opened };
  }
  const [, hashes] = HEADING.exec(rest) ?? [];
  if (hashes === undefined) {
    // The line under a heading: ===.
    if (/^={3,}\s*$/.test(rest)) mark(at, line.length);
    else gather(spansOf(rest), at, marks);
    return { kind: "text", marks, fence: "" };
  }
  mark(at, at + hashes.length);
  const words = rest.slice(hashes.length);
  const end = CLOSING.exec(words)?.index ?? words.length;
  if (end < words.length) mark(at + hashes.length + end, line.length);
  gather(spansOf(words.slice(0, end)), at + hashes.length, marks);
  return { kind: "heading", marks, fence: "" };
}

/** Add the marks of `spans`, which stand `offset` into the line, to `out`. */
function gather(spans: Span[], offset: number, out: MarkdownMark[]): void {
  const add = (from: number, to: number, kind: MarkdownMark["kind"]) => {
    if (to > from) out.push({ from: offset + from, to: offset + to, kind });
  };
  for (const span of spans) {
    if (span.kind === "text") continue;
    if (span.kind === "escape") {
      add(span.from, span.from + 1, "mark");
      continue;
    }
    add(span.from, span.start, "mark");
    if (span.kind !== "image") add(span.start, span.end, span.kind);
    const address = "address" in span ? span.address : undefined;
    if (address) {
      add(span.end, address.from, "mark");
      add(address.from, address.to, "address");
      add(address.to, span.to, "mark");
    } else add(span.end, span.to, "mark");
    if ("children" in span) gather(span.children, offset, out);
  }
}
