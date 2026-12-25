/**
 * The instant tier of her answers (ADR 0875): every answer shows as parts, even one she only said.
 * Her words, as they come, are laid out with the templates' parts at no cost of time: the first
 * sentence leads, a Markdown table becomes a table, numbered lines steps, `[ ]` lines a checklist,
 * `label: value` lines rows, other bullets a list, the rest text. A fence named `part` among her
 * words holds a part as a card's blocks would (ADR 0891, `inline.ts`): it is drawn where it
 * stands, as far as it has come while her answer is still coming. It never fails: words it cannot
 * read stay text, and a part that does not read is left out. Pure, but for remembering which rows
 * and tables it made from her words (`spoken.ts`), where a line that starts with "=" is her words.
 */
import { type Block, type Cell, MOST, readBlock } from "./blocks";
import { repairs, splitSaid } from "./inline";
import { heldTogether } from "./loose";
import { isObject } from "./read";
import { spoken } from "./spoken";

const ORDERED = /^\s*\d+[.)]\s+(.*)$/;
const TASK = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;
const PAIR = /^\s*(?:\*\*)?([^:：|*]{1,24}?)(?:\*\*)?\s*[:：]\s+(.{1,80})$/;
const ROW = /^\s*\|.*\|\s*$/;
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;
const FENCE = /^\s*```/;
/** Where a first sentence ends: . ! ? and their wide forms, then a space or the end. */
const SENTENCE = /^(.{8,200}?[.!?。！？])(\s+|$)/s;

type Kind = "ordered" | "task" | "bullet" | "pair" | "table" | "text";

const cut = (text: string, most: number) =>
  text.length <= most ? text : `${text.slice(0, most - 1)}…`;

function kindOf(line: string): Kind {
  if (ROW.test(line)) return "table";
  if (TASK.test(line)) return "task";
  if (ORDERED.test(line)) return "ordered";
  if (BULLET.test(line)) return "bullet";
  if (PAIR.test(line) && !/https?:\/\/\S*$/.test(line)) return "pair";
  return "text";
}

const cellOf = (text: string): Cell => {
  const plain = text.trim();
  const n = Number(plain.replace(/,/g, ""));
  return plain !== "" && /^-?[\d,]+(\.\d+)?$/.test(plain) && Number.isFinite(n) ? n : plain;
};

function tableOf(lines: string[]): Block | null {
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((c) => c.trim());
  const [head, rule, ...rest] = lines;
  if (!head || !rule || !RULE.test(rule)) return null;
  const columns = cells(head)
    .slice(0, MOST.columns)
    .map((c) => cut(c, MOST.cell));
  const rows = rest.slice(0, MOST.rows).map((line) =>
    cells(line)
      .slice(0, columns.length)
      .map((c) => cellOf(cut(c, MOST.cell))),
  );
  return spoken({ type: "table", columns, rows });
}

/** `**Title** rest`, `Title: rest`, or the item as its own title. */
function stepOf(item: string): { title: string; text?: string } {
  const bold = /^\*\*(.+?)\*\*[\s:：.\-–—]*(.*)$/.exec(item);
  if (bold?.[1]) return withText(bold[1], bold[2] ?? "");
  const named = /^(.{1,60}?)[:：]\s+(.+)$/.exec(item);
  if (named?.[1]) return withText(named[1], named[2] ?? "");
  if (item.length <= MOST.label) return { title: item };
  return { title: cut(item, MOST.label), text: cut(item, 400) };
}

const withText = (title: string, text: string) => ({
  title: cut(title.trim(), MOST.label),
  ...(text.trim() ? { text: cut(text.trim(), 400) } : {}),
});

/** A group of lines of one kind as a part; null when it is not one after all. */
function partOf(kind: Kind, lines: string[]): Block | null {
  const items = (re: RegExp, at = 1) =>
    lines.map((l) => (re.exec(l)?.[at] ?? l).trim()).filter(Boolean);
  switch (kind) {
    case "table":
      return tableOf(lines);
    case "task":
      return {
        type: "checklist",
        items: lines.slice(0, MOST.items).map((l) => {
          const m = TASK.exec(l);
          return {
            text: cut((m?.[2] ?? l).trim(), MOST.note),
            ...(m?.[1] !== " " ? { done: true } : {}),
          };
        }),
      };
    case "ordered": {
      const steps = items(ORDERED).slice(0, MOST.items);
      return steps.length >= 2
        ? { type: "steps", items: steps.map(stepOf) }
        : { type: "list", items: steps.map((s) => cut(s, MOST.note)), ordered: true };
    }
    case "bullet": {
      const all = items(BULLET);
      const pairs = all.map((i) => PAIR.exec(i));
      if (all.length >= 2 && pairs.every(Boolean)) return rowsOf(pairs);
      return { type: "list", items: all.slice(0, MOST.items).map((i) => cut(i, MOST.note)) };
    }
    case "pair": {
      if (lines.length < 2) return null;
      return rowsOf(lines.map((l) => PAIR.exec(l)));
    }
    default:
      return null;
  }
}

function rowsOf(pairs: Array<RegExpExecArray | null>): Block {
  const items = pairs.slice(0, MOST.items).map((m) => ({
    label: cut((m?.[1] ?? "").replace(/\*\*/g, "").trim(), MOST.label),
    value: cellValue(cut((m?.[2] ?? "").replace(/\*\*/g, "").trim(), MOST.value)),
  }));
  return spoken({ type: "rows", items });
}

const cellValue = (text: string) => {
  const cell = cellOf(text);
  return cell === null ? text : cell;
};

/** A run of her words as parts; the first run of an answer starts with its lead. */
function wordsBlocks(text: string, leads: boolean): Block[] {
  const lines = text.split("\n");
  const groups: Array<{ kind: Kind; lines: string[] }> = [];
  let fenced = false;
  for (const raw of lines) {
    const fence = FENCE.test(raw);
    const heading = HEADING.exec(raw);
    const line = heading?.[1] ? `**${heading[1].trim()}**` : raw;
    const kind: Kind = fenced || fence ? "text" : line.trim() ? kindOf(line) : "text";
    if (fence) fenced = !fenced;
    const last = groups.at(-1);
    const blank = !line.trim() && !fenced;
    if (last && last.kind === kind && !(blank && kind !== "text")) last.lines.push(line);
    else if (!blank || last?.kind === "text") groups.push({ kind, lines: [line] });
  }
  const blocks: Block[] = [];
  const words = (body: string) => {
    for (const para of body.split(/\n\s*\n/)) {
      const t = para.trim();
      if (!t) continue;
      if (leads && !blocks.length) lead(t);
      else blocks.push({ type: "text", text: cut(t, MOST.text) });
    }
  };
  const lead = (t: string) => {
    if (t.length <= MOST.lead && !t.includes("\n")) {
      blocks.push({ type: "lead", text: t });
      return;
    }
    const first = SENTENCE.exec(t);
    const head = first?.[1] ?? cut(t.split("\n")[0] ?? t, MOST.lead);
    blocks.push({ type: "lead", text: cut(head.trim(), MOST.lead) });
    const rest = t.slice(first?.[0].length ?? head.length).trim();
    if (rest && !rest.startsWith("…")) blocks.push({ type: "text", text: cut(rest, MOST.text) });
  };
  for (const group of groups) {
    const part = group.kind === "text" ? null : partOf(group.kind, group.lines);
    if (part) blocks.push(part);
    else words(group.lines.join("\n"));
  }
  return blocks;
}

/** The parts a value holds: one part or a list of them, each read alone; null where one fails. */
function partsIn(value: unknown): Block[] | null {
  const items = Array.isArray(value) ? value : [value];
  const blocks: Block[] = [];
  for (const [i, item] of items.entries()) {
    if (!isObject(item)) return null;
    try {
      blocks.push(readBlock(item, `part[${i}]`));
    } catch {
      return null;
    }
  }
  return blocks;
}

/**
 * The parts of a fence. Closed, it is what it holds, a part that does not read left out. Still
 * open, it is the most of it whose every part reads: the entry she is still writing waits, so a
 * chart grows and does not come and go.
 */
export function fenceBlocks(text: string, open: boolean): Block[] {
  for (const value of repairs(text)) {
    const blocks = partsIn(value);
    if (blocks?.length) return blocks;
    if (open) continue;
    // Closed: the parts of it that read, one by one.
    const items = Array.isArray(value) ? value : [value];
    return items.flatMap((item) => partsIn(item) ?? []);
  }
  return [];
}

/** Her words as the parts of an answer: at least a lead, at most the parts an answer holds. */
export function autoBlocks(spoken: string): Block[] {
  const blocks: Block[] = [];
  for (const run of splitSaid(spoken)) {
    if ("words" in run) blocks.push(...wordsBlocks(run.words, blocks.length === 0));
    else blocks.push(...fenceBlocks(run.part, run.open));
  }
  return heldTogether(blocks.slice(0, MOST.blocks));
}

/** A short title for an answer from what the person said, or from its lead. */
export function titleOf(line: string, blocks: readonly Block[]): string {
  const said = line.replace(/\s+/g, " ").trim();
  if (said) return cut(said, 40);
  const first = blocks.find((b) => b.type === "lead");
  return first && "text" in first ? cut(first.text, 40) : "";
}
