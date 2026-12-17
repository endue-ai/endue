/**
 * An agent's whole answer as its bubble shows it when opened in place (ADR 0796): paragraphs,
 * lists and code keep their shape, a heading reads as a strong line, inline code and bold keep
 * their marks, and a link reads as its words. Text only: nothing in it runs or navigates.
 */
import { type Child, h } from "./dom";

/** The longest answer drawn in a bubble; the rest is in the agent's window. */
export const SAID_TEXT = 4000;

/** One line's inline marks: `code`, **bold**, and [words](link) as its words. */
function inline(line: string): Child[] {
  const out: Child[] = [];
  const marks = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\([^)]*\)/g;
  let at = 0;
  for (const m of line.matchAll(marks)) {
    if (m.index > at) out.push(line.slice(at, m.index));
    if (m[1] !== undefined) out.push(h("code", {}, m[1]));
    else if (m[2] !== undefined) out.push(h("strong", {}, m[2]));
    else out.push(m[3] ?? "");
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push(line.slice(at));
  return out;
}

const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** The blocks of `text`, cut at `SAID_TEXT` characters. */
export function saidBlocks(text: string): HTMLElement[] {
  const cut = text.length > SAID_TEXT ? `${text.slice(0, SAID_TEXT)}…` : text;
  const blocks: HTMLElement[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | undefined;
  let code: string[] | undefined;
  const endPara = () => {
    if (para.length) blocks.push(h("p", {}, ...inline(para.join(" "))));
    para = [];
  };
  const endList = () => {
    if (list)
      blocks.push(
        h(list.ordered ? "ol" : "ul", {}, ...list.items.map((i) => h("li", {}, ...inline(i)))),
      );
    list = undefined;
  };
  for (const raw of cut.split("\n")) {
    const line = raw.trimEnd();
    if (code) {
      if (/^\s*(?:```|~~~)/.test(line)) {
        blocks.push(h("pre", {}, h("code", {}, code.join("\n"))));
        code = undefined;
      } else code.push(raw);
      continue;
    }
    if (/^\s*(?:```|~~~)/.test(line)) {
      endPara();
      endList();
      code = [];
    } else if (!line.trim()) {
      endPara();
      endList();
    } else if (/^\s*#{1,6}\s/.test(line)) {
      endPara();
      endList();
      blocks.push(h("p", {}, h("strong", {}, ...inline(line.replace(/^\s*#{1,6}\s+/, "")))));
    } else if (ITEM.test(line)) {
      endPara();
      const ordered = /^\s*\d/.test(line);
      if (list && list.ordered !== ordered) endList();
      list ??= { ordered, items: [] };
      list.items.push(line.replace(ITEM, ""));
    } else {
      endList();
      para.push(line.trim());
    }
  }
  if (code) blocks.push(h("pre", {}, h("code", {}, code.join("\n"))));
  endPara();
  endList();
  return blocks;
}
