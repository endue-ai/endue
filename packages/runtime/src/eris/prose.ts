/**
 * Her answers and agents' replies as a person reads them (issue 161 finding 6, ADR 0796): the one
 * reader of Markdown for every place that shows them (her turn's card, her card's text, her answer
 * card, an agent's bubble and its conversation window), so a reply keeps its shape wherever it
 * shows. Paragraphs keep their lines; `-`, `*`, `+` and numbered items are lists, nested by indent,
 * with task boxes as ☐ and ☑; fenced code is a code block; `>` a quote; a pipe table a table;
 * `---` a rule; a heading a strong line. Inline: **bold**, *emphasis*, `code`, ~~struck~~, and a
 * link reads as its words. Built from text nodes only, so what a brain or an agent writes is never
 * markup, and nothing in it runs or navigates. `prose.css` gives the blocks their shape inside any
 * container that carries `eris-prose`.
 */
import "./prose.css";

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
/** A table's line under its head: cells of dashes, each with an optional colon at either end. */
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const TASK = /^\[([ xX])\]\s+/;

/**
 * One line's marks, leftmost first: `code`, **bold**, __bold__, ~~struck~~, [words](link),
 * *emphasis*, and <https://…> as its address. Emphasis needs a word edge on both sides, so
 * `2 * 3 * 4` stays as written.
 */
const MARKS =
  /`([^`]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|~~(?=\S)(.+?)(?<=\S)~~|\[([^\]]+)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)|(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])|<((?:https?:\/\/|mailto:)[^>\s]+)>/g;

/** A backslash-escaped mark is kept apart while the marks are read, as a private-use character. */
const ESCAPED = /\\([!-/:-@[-`{-~])/g;
const KEPT = /[\ue000-\ue07f]/g;
const hide = (text: string) =>
  text.replace(ESCAPED, (_, c: string) => String.fromCharCode(0xe000 + c.charCodeAt(0)));
const unhide = (text: string) =>
  text.replace(KEPT, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000));
/** Inside code the backslash was the writer's own. */
const verbatim = (text: string) =>
  text.replace(KEPT, (c) => `\\${String.fromCharCode(c.charCodeAt(0) - 0xe000)}`);

function marks(doc: Document, line: string): Node[] {
  const out: Node[] = [];
  let at = 0;
  const text = (s: string) => doc.createTextNode(unhide(s));
  const wrap = (tag: string, inner: string) => {
    const el = doc.createElement(tag);
    el.append(...marks(doc, inner));
    return el;
  };
  for (const m of line.matchAll(MARKS)) {
    const index = m.index ?? 0;
    if (index > at) out.push(text(line.slice(at, index)));
    const [, code, bold, under, struck, words, em, url] = m;
    if (code !== undefined) {
      const el = doc.createElement("code");
      el.textContent = verbatim(code);
      out.push(el);
    } else if (bold !== undefined || under !== undefined)
      out.push(wrap("strong", bold ?? under ?? ""));
    else if (struck !== undefined) out.push(wrap("del", struck));
    else if (words !== undefined) out.push(...marks(doc, words));
    else if (em !== undefined) out.push(wrap("em", em));
    else out.push(text(url ?? ""));
    at = index + m[0].length;
  }
  if (at < line.length) out.push(text(line.slice(at)));
  return out;
}

/** `line`'s inline marks as nodes: text and the few elements above, nothing else. */
export function inline(doc: Document, line: string): Node[] {
  return marks(doc, hide(line));
}

/** The cells of a table's line, its outer pipes taken off; `\|` is a pipe inside a cell. */
function cells(line: string): string[] {
  const inner = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
}

/** Whether a pipe table starts at line `i`: a line with a pipe over a line of dashed cells. */
const tableAt = (lines: readonly string[], i: number) => {
  const under = lines[i + 1] ?? "";
  return (lines[i] ?? "").includes("|") && under.includes("-") && DIVIDER.test(under);
};

/** The pipe table at line `i` into `out`; returns its last line. Cells past the head's are left. */
function table(doc: Document, lines: readonly string[], i: number, out: HTMLElement[]): number {
  const head = cells(lines[i] ?? "");
  const align = cells(lines[i + 1] ?? "").map((c) =>
    /^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "end" : undefined,
  );
  const cell = (tag: "th" | "td", words: string, at: number) => {
    const el = doc.createElement(tag);
    const how = align[at];
    if (how) el.dataset.align = how;
    el.append(...inline(doc, words));
    return el;
  };
  const row = (tag: "th" | "td", values: string[]) => {
    const tr = doc.createElement("tr");
    tr.append(...head.map((_, at) => cell(tag, values[at] ?? "", at)));
    return tr;
  };
  const thead = doc.createElement("thead");
  thead.append(row("th", head));
  const tbody = doc.createElement("tbody");
  let at = i + 2;
  for (; at < lines.length && (lines[at] ?? "").trim() && (lines[at] ?? "").includes("|"); at++)
    tbody.append(row("td", cells(lines[at] ?? "")));
  const el = doc.createElement("table");
  el.append(thead, tbody);
  out.push(el);
  return at - 1;
}

const indentOf = (space: string) => space.replace(/\t/g, "    ").length;

interface Open {
  indent: number;
  ordered: boolean;
  el: HTMLOListElement | HTMLUListElement;
}

/**
 * Draws a fence in place of its code block: what stands there, null for nothing, or undefined
 * for a fence that is not its own. `closed` is false while the fence's end has not come yet.
 */
export type FenceDrawer = (
  name: string,
  body: string,
  closed: boolean,
) => HTMLElement | null | undefined;

/** The blocks of `text`, in order. */
function blocks(doc: Document, text: string, fence?: FenceDrawer): HTMLElement[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: HTMLElement[] = [];
  let para: string[] = [];
  let lists: Open[] = [];
  /** A blank line in a list: the list goes on only if an item comes next. */
  let gap = false;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K) => doc.createElement(tag);
  const endPara = () => {
    if (!para.length) return;
    const p = make("p");
    para.forEach((line, i) => {
      if (i > 0) p.append(make("br"));
      p.append(...inline(doc, line));
    });
    out.push(p);
    para = [];
  };
  const endLists = () => {
    lists = [];
    gap = false;
  };
  const end = () => {
    endPara();
    endLists();
  };
  const item = (space: string, mark: string, words: string) => {
    endPara();
    const indent = indentOf(space);
    const ordered = /\d/.test(mark);
    while (lists.length && (lists.at(-1)?.indent ?? 0) > indent) lists.pop();
    let top = lists.at(-1);
    if (top && top.indent === indent && top.ordered !== ordered) {
      lists.pop();
      top = lists.at(-1);
    }
    if (!top || top.indent < indent) {
      const el = make(ordered ? "ol" : "ul");
      const start = Number.parseInt(mark, 10);
      if (ordered && start !== 1) el.setAttribute("start", String(start));
      const parent = top?.el.lastElementChild;
      if (parent) parent.append(el);
      else out.push(el);
      top = { indent, ordered, el };
      lists.push(top);
    }
    const li = make("li");
    const task = TASK.exec(words);
    li.append(
      ...inline(
        doc,
        task ? `${task[1] === " " ? "☐" : "☑"} ${words.slice(task[0].length)}` : words,
      ),
    );
    top.el.append(li);
    gap = false;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (FENCE.test(line)) {
      end();
      const code: string[] = [];
      const name = line
        .trim()
        .replace(/^(```|~~~)/, "")
        .trim();
      for (i++; i < lines.length && !FENCE.test(lines[i] ?? ""); i++) code.push(lines[i] ?? "");
      const drawn = fence?.(name, code.join("\n"), i < lines.length);
      if (drawn !== undefined) {
        if (drawn) out.push(drawn);
        continue;
      }
      const pre = make("pre");
      pre.className = "desk-code";
      const el = make("code");
      el.textContent = code.join("\n");
      pre.append(el);
      out.push(pre);
      continue;
    }
    if (!line.trim()) {
      endPara();
      if (lists.length) gap = true;
      continue;
    }
    const listed = ITEM.exec(line);
    if (RULE.test(line)) {
      end();
      out.push(make("hr"));
    } else if (listed) {
      item(listed[1] ?? "", listed[2] ?? "-", listed[3] ?? "");
    } else if (HEADING.test(line)) {
      end();
      const p = make("p");
      const strong = make("strong");
      strong.append(...inline(doc, HEADING.exec(line)?.[1] ?? ""));
      p.append(strong);
      out.push(p);
    } else if (QUOTE.test(line)) {
      end();
      const inner: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i] ?? ""); i++)
        inner.push(QUOTE.exec(lines[i] ?? "")?.[1] ?? "");
      i--;
      const quote = make("blockquote");
      quote.append(...blocks(doc, inner.join("\n"), fence));
      out.push(quote);
    } else if (tableAt(lines, i)) {
      end();
      i = table(doc, lines, i, out);
    } else if (lists.length && !gap) {
      // A line under an item, indented or not, goes on that item.
      const li = lists.at(-1)?.el.lastElementChild;
      li?.append(make("br"), ...inline(doc, line.trim()));
    } else {
      endLists();
      para.push(line.trim());
    }
  }
  end();
  return out;
}

/**
 * `text` as blocks, in order. `fence` may draw some fences itself: her answers' parts, where her
 * own words are shown (ADR 0891).
 */
export function prose(doc: Document, text: string, fence?: FenceDrawer): HTMLElement[] {
  return blocks(doc, text.trim(), fence);
}

/** Elements whose end reads as a pause when the blocks are read as one run of words. */
const PAUSE = new Set(["P", "LI", "TR", "TD", "TH", "PRE", "BLOCKQUOTE", "BR", "HR"]);

/** `text` as one run of words: its blocks, items and cells read in a line, its marks taken off. */
export function proseLine(doc: Document, text: string): string {
  const words: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) words.push(node.textContent ?? "");
    node.childNodes.forEach(walk);
    if (node.nodeType === 1 && PAUSE.has((node as Element).tagName)) words.push(" ");
  };
  prose(doc, text).forEach(walk);
  return words.join("").replace(/\s+/g, " ").trim();
}
