// The spans of a text in Markdown, without a DOM: where emphasis, code, links and images begin and
// end, for desk-markdown to draw and for an editor to colour. CommonMark's rules with two changes: a
// closing `**` may stand before a letter, so `**"굵게"**는` is bold (Korean, Chinese and Japanese put a
// particle right after a word), and links do not nest. Every look-ahead ends, so a long line of
// brackets takes no longer than a long line of words.

type Place = { from: number; to: number };
/** A span with marks around it: `from` to `to` with them, `start` to `end` without. */
type Marked = Place & { start: number; end: number };

/** One span of a text by its place in it. An `escape` is a backslash and the mark it keeps as text. */
export type Span =
  | ({ kind: "text" } & Place)
  | ({ kind: "escape" } & Place)
  | ({ kind: "code" } & Marked)
  | ({ kind: "em" | "strong" | "strike"; children: Span[] } & Marked)
  | ({ kind: "link"; children: Span[]; address?: Place } & Marked)
  | ({ kind: "image"; address: Place } & Marked);

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "em" | "strong" | "strike"; children: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: Inline[] }
  | { kind: "image"; alt: string; address: string };

/** The link schemes that may become links; anything else stays text. */
const SAFE = /^(https?:|mailto:)/i;
const AUTO = /<(?:https?:\/\/|mailto:)[^\s<>]+>/iy;
const SPECIAL = /[\\`![<*_~]/g;
const PAIRED = /[\\`[\]]/g;
const PUNCTUATION = /[!-/:-@[-`{-~]/;
const ESCAPED = /\\([!-/:-@[-`{-~])/g;
const LETTER = /[\p{L}\p{N}_]/u;
/** Scripts that write a particle right after a word: `_기울임_은` closes, `_snake_case` does not. */
const JOINED = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** How many marks may wait at once, and so how deep emphasis nests: the oldest ones become text. */
const WAITING = 50;
/** How deep the parentheses of an address nest, as in CommonMark's own parsers. */
const PARENTHESES = 32;

/** Marks that wait for the ones that close them, `left` of `length`, and the spans after them. */
type Open = Place & {
  mark: string;
  left: number;
  length: number;
  closes: boolean;
  spans: Span[];
};

/** Where each code span ends and each bracket closes, by where it starts. */
type Pairs = { codes: Map<number, number>; brackets: Map<number, number> };

/** The spans of `text` in order; together they cover all of it. */
export function spansOf(text: string): Span[] {
  return scan(text, 0, text.length, pairs(text), false);
}

/** The inline parts of one block's text, with neighbouring text joined. */
export function parseInline(text: string): Inline[] {
  return inlines(text, spansOf(text));
}

function inlines(text: string, spans: Span[]): Inline[] {
  const out: Inline[] = [];
  const push = (inline: Inline) => {
    const last = out[out.length - 1];
    if (inline.kind === "text" && last?.kind === "text") last.text += inline.text;
    else out.push(inline);
  };
  const plain = (from: number, to: number) => text.slice(from, to).replace(ESCAPED, "$1");
  for (const span of spans) {
    if (span.kind === "text") push({ kind: "text", text: text.slice(span.from, span.to) });
    else if (span.kind === "escape")
      push({ kind: "text", text: text.slice(span.from + 1, span.to) });
    else if (span.kind === "code")
      push({ kind: "code", text: text.slice(span.start, span.end).trim() });
    else if (span.kind === "image") {
      const address = plain(span.address.from, span.address.to);
      push({ kind: "image", alt: plain(span.start, span.end), address });
    } else if (span.kind === "link") {
      const { from, to } = span.address ?? { from: span.start, to: span.end };
      const href = plain(from, to);
      const children = inlines(text, span.children);
      if (SAFE.test(href)) push({ kind: "link", href, children });
      else children.forEach(push);
    } else push({ kind: span.kind, children: inlines(text, span.children) });
  }
  return out;
}

function scan(text: string, from: number, to: number, pairs: Pairs, linked: boolean): Span[] {
  const open: Open[] = [{ mark: "", from, to: from, left: 0, length: 0, closes: false, spans: [] }];
  const put = (span: Span) => join((open[open.length - 1] as Open).spans, span);
  let at = from;
  while (at < to) {
    SPECIAL.lastIndex = at;
    const next = Math.min(SPECIAL.exec(text)?.index ?? to, to);
    if (next > at) put({ kind: "text", from: at, to: next });
    if (next === to) break;
    at = next;
    const span = marked(text, at, to, pairs, linked);
    if (span) {
      put(span);
      at = span.to;
      continue;
    }
    const mark = text[at] as string;
    const end = "*_~`".includes(mark) ? at + run(text, at, to) : at + 1;
    if ("*_~".includes(mark)) emphasis(text, { from: at, to: end }, { from, to }, open);
    else put({ kind: "text", from: at, to: end });
    at = end;
  }
  while (open.length > 1) fold(open, 1);
  return (open[0] as Open).spans;
}

/** The escape, code span, link or image that starts at `at`, or null. */
function marked(text: string, at: number, to: number, pairs: Pairs, linked: boolean): Span | null {
  const mark = text[at];
  if (mark === "\\")
    return at + 1 < to && PUNCTUATION.test(text[at + 1] as string)
      ? { kind: "escape", from: at, to: at + 2 }
      : null;
  if (mark === "`") {
    const end = pairs.codes.get(at);
    if (end === undefined || end > to) return null;
    const length = run(text, at, to);
    return { kind: "code", from: at, to: end, start: at + length, end: end - length };
  }
  if (mark === "<") {
    AUTO.lastIndex = at;
    const end = !linked && AUTO.test(text) ? AUTO.lastIndex : to + 1;
    if (end > to) return null;
    const words = { from: at + 1, to: end - 1 };
    const children: Span[] = [{ kind: "text", ...words }];
    return { kind: "link", from: at, to: end, start: words.from, end: words.to, children };
  }
  const image = mark === "!";
  const start = image ? at + 2 : at + 1;
  if (text[start - 1] !== "[" || (linked && !image)) return null;
  const end = pairs.brackets.get(start - 1);
  if (end === undefined || end >= to || text[end + 1] !== "(") return null;
  const target = targetAt(text, end + 2, to);
  if (!target) return null;
  const place = { from: at, to: target.to, start, end, address: target.address };
  if (image) return { kind: "image", ...place };
  if (start === end) return null;
  return { kind: "link", ...place, children: scan(text, start, end, pairs, true) };
}

/** What stands in a link's parentheses, from after the first to after the last, or null. */
function targetAt(text: string, from: number, to: number): { address: Place; to: number } | null {
  let at = skip(text, from, to);
  let address: Place;
  if (text[at] === "<") {
    const end = closing(text, at + 1, to, ">", "<");
    if (end < 0) return null;
    address = { from: at + 1, to: end };
    at = end + 1;
  } else {
    const start = at;
    let depth = 0;
    for (; at < to && !space(text[at]); at += 1) {
      const char = text[at] as string;
      if (char === "\\" && PUNCTUATION.test(text[at + 1] ?? "")) at += 1;
      else if (char === "(") depth += 1;
      else if (char === ")") depth -= 1;
      if (depth < 0) break;
      if (depth > PARENTHESES) return null;
    }
    if (depth > 0) return null;
    address = { from: start, to: at };
  }
  const after = skip(text, at, to);
  const quote = text[after] ?? "";
  if (after > at && `"'(`.includes(quote) && quote !== "") {
    const end = closing(text, after + 1, to, quote === "(" ? ")" : quote, quote === "(" ? "(" : "");
    if (end < 0) return null;
    at = skip(text, end + 1, to);
  } else at = after;
  return at < to && text[at] === ")" ? { address, to: at + 1 } : null;
}

/** Close what the marks at `run` close, then let the rest wait or be text. */
function emphasis(text: string, run: Place, within: Place, open: Open[]): void {
  const mark = text[run.from] as string;
  const length = run.to - run.from;
  const before = run.from > within.from ? (text[run.from - 1] as string) : " ";
  const after = run.to < within.to ? (text[run.to] as string) : " ";
  // One tilde is a range or a drawn-out word (`3~5`, `네~`), so only two strike.
  const known = mark !== "~" || length === 2;
  const word = mark === "_";
  const opens = known && !space(after) && !(word && LETTER.test(before));
  const closes = known && !space(before) && !(word && LETTER.test(after) && !JOINED.test(after));
  let at = run.from;
  while (closes && at < run.to) {
    const index = opener(open, mark, length, opens);
    if (index < 0) break;
    while (open.length - 1 > index) fold(open, index + 1);
    const frame = open[index] as Open;
    const use = frame.left > 1 && run.to - at > 1 ? 2 : 1;
    const start = frame.from + frame.left;
    const kind = mark === "~" ? "strike" : use === 2 ? "strong" : "em";
    const place = { from: start - use, to: at + use, start, end: at };
    frame.spans = [{ kind, ...place, children: frame.spans }];
    frame.left -= use;
    at += use;
    if (frame.left === 0) fold(open, index);
  }
  if (at === run.to) return;
  if (opens) {
    open.push({ mark, from: at, to: run.to, left: run.to - at, length, closes, spans: [] });
    if (open.length > WAITING) fold(open, 1);
  } else join((open[open.length - 1] as Open).spans, { kind: "text", from: at, to: run.to });
}

/** The nearest waiting marks that `length` of `mark` may close, or -1. */
function opener(open: Open[], mark: string, length: number, opens: boolean): number {
  for (let index = open.length - 1; index > 0; index -= 1) {
    const frame = open[index] as Open;
    if (frame.mark !== mark) continue;
    // CommonMark's rule of three: `*a**b*` is one emphasis with `**` in it.
    const three = (frame.closes || opens) && (frame.length + length) % 3 === 0;
    if (!three || (frame.length % 3 === 0 && length % 3 === 0)) return index;
  }
  return -1;
}

/** Nothing more waits at `index`: the marks left are text, and its spans go to the one under it. */
function fold(open: Open[], index: number): void {
  const [frame] = open.splice(index, 1) as [Open];
  const { spans } = open[index - 1] as Open;
  if (frame.left > 0) join(spans, { kind: "text", from: frame.from, to: frame.from + frame.left });
  for (const span of frame.spans) join(spans, span);
}

/** Put `span` after `spans`, joined with the text before it where both are text. */
function join(spans: Span[], span: Span): void {
  const last = spans[spans.length - 1];
  if (span.kind === "text" && last?.kind === "text") last.to = span.to;
  else spans.push(span);
}

function pairs(text: string): Pairs {
  const codes = new Map<number, number>();
  const brackets = new Map<number, number>();
  const waiting: number[] = [];
  PAIRED.lastIndex = 0;
  for (let found = PAIRED.exec(text); found; found = PAIRED.exec(text)) {
    const at = found.index;
    const mark = text[at];
    if (mark === "\\") PAIRED.lastIndex = at + 2;
    else if (mark === "[") waiting.push(at);
    else if (mark === "]") {
      const start = waiting.pop();
      if (start !== undefined) brackets.set(start, at);
    } else {
      const length = run(text, at, text.length);
      const end = codeEnd(text, at + length, length);
      if (end > 0) codes.set(at, end);
      PAIRED.lastIndex = Math.max(end, at + length);
    }
  }
  return { codes, brackets };
}

/** Where the code span that `length` backticks opened ends, or -1: as many of them close it. */
function codeEnd(text: string, from: number, length: number): number {
  let at = text.indexOf("`", from);
  while (at >= 0) {
    const found = run(text, at, text.length);
    if (found === length) return at + found;
    at = text.indexOf("`", at + found);
  }
  return -1;
}

/** How many times the mark at `at` repeats. */
function run(text: string, at: number, to: number): number {
  let end = at + 1;
  while (end < to && text[end] === text[at]) end += 1;
  return end - at;
}

/** Where `close` stands with no backslash before it, or -1; `stop` ends the search. */
function closing(text: string, from: number, to: number, close: string, stop: string): number {
  for (let at = from; at < to; at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (char === close) return at;
    else if (char === stop) return -1;
  }
  return -1;
}

const space = (char: string | undefined) =>
  char === " " ||
  char === "\t" ||
  char === "\n" ||
  (char !== undefined && char > "\x7f" && /\s/.test(char));

function skip(text: string, from: number, to: number): number {
  let at = from;
  while (at < to && space(text[at])) at += 1;
  return at;
}
