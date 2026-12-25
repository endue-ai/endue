/**
 * What Eris is told of her answers on screen (ADR 0875): with each line the desk's snapshot says
 * which of them the person sees, where, what each shows in short words and what the person did in
 * it (`BrainDesk.answers`), so "this one", "the second option" or "step 3" reach the right answer.
 * Pure.
 */
import type { BrainDeskAnswer, BrainDeskAnswers } from "@endue-ai/bridge";
import type { Answers } from "./answers";
import type { Block, Chart } from "./blocks";
import { chartRows, isPicked } from "./chart-values";
import { envOf, resolved } from "./resolve";

const SHOWS = 600;
const DID = 120;

const cut = (text: string, most: number) =>
  text.length <= most ? text : `${text.slice(0, most - 1)}…`;
const flat = (text: string) =>
  text
    .replace(/[*`_#>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const join = (items: readonly string[], most = 4) =>
  items.slice(0, most).join("; ") + (items.length > most ? `; … ${items.length - most} more` : "");

/** One part in a few words. */
function partWords(block: Block): string {
  switch (block.type) {
    case "lead":
    case "text":
      return cut(flat(block.text), 160);
    case "stat":
      return `${block.label}: ${block.value}${block.unit ? ` ${block.unit}` : ""}`;
    case "stats":
      return join(block.items.map((s) => `${s.label} ${s.value}${s.unit ? ` ${s.unit}` : ""}`));
    case "rows":
      return join(block.items.map((r) => `${r.label}: ${r.value}`));
    case "list":
      return join(block.items);
    case "checklist":
      return `checklist: ${join(block.items.map((i) => i.text))}`;
    case "steps":
      return `${block.items.length} steps: ${join(block.items.map((s) => s.title))}`;
    case "compare":
      return `compares ${block.items.map((c) => c.title).join(" / ")}`;
    case "table":
      return `table of ${block.rows.length} rows (${block.columns.join(", ")})`;
    case "chart":
      return chartWords(block);
    case "timeline":
      return `timeline: ${join(block.items.map((s) => `${s.start}${s.end ? `-${s.end}` : ""} ${s.title}`))}`;
    case "progress":
      return `${block.label} ${block.value}/${block.max}${block.unit ? ` ${block.unit}` : ""}`;
    case "choices":
      return `choices: ${block.items.join(" / ")}`;
    case "actions":
      return `buttons: ${block.items.map((a) => a.title).join(" / ")}`;
    case "tabs":
      return `tabs: ${block.items.map((t) => t.title).join(" / ")}`;
    case "slider":
    case "stepper":
      return `${block.type} ${block.label}: ${block.value}${block.unit ? ` ${block.unit}` : ""} (${block.min} to ${block.max})`;
  }
}

/**
 * A chart in a few words: its kind, its series, the x it runs over, and where its values are
 * highest and lowest, so a line about it ("the peak", "the last one") finds its number.
 */
function chartWords(block: Chart): string {
  const { entries, x, groups } = chartRows(block, "en");
  const [first] = entries;
  if (!first) return `${block.kind} chart`;
  type Entry = typeof first;
  const last = entries.at(-1) ?? first;
  const high = entries.reduce((a, b) => (b.value > a.value ? b : a), first);
  const low = entries.reduce((a, b) => (b.value < a.value ? b : a), first);
  const at = (entry: Entry) =>
    [x(entry) || entry.group, groups.length ? entry.group : ""].filter(Boolean).join(" ");
  const said = (entry: Entry) => `${entry.value} at ${at(entry)}`;
  const unit = block.unit ? ` in ${block.unit}` : "";
  const series = groups.length ? ` for ${groups.join(", ")}` : "";
  const over = entries.length > 1 && x(first) ? `, ${x(first)} to ${x(last)}` : "";
  const ends = high !== low ? `, highest ${said(high)}, lowest ${said(low)}` : "";
  return cut(`${block.kind} chart of ${entries.length} values${unit}${series}${over}${ends}`, 200);
}

/** What the person did in each part, in words. */
function didWords(blocks: readonly Block[], did: Record<string, unknown>, at = ""): string[] {
  const out: string[] = [];
  blocks.forEach((block, i) => {
    const key = `${at}${i}`;
    const value = did[key];
    if (block.type === "checklist" && Array.isArray(value)) {
      const ticked = block.items.filter((_, n) => value[n]).map((item) => item.text);
      out.push(ticked.length ? `ticked: ${join(ticked, 3)}` : "ticked none");
    } else if (block.type === "steps" && typeof value === "number") {
      out.push(`on step ${value + 1} of ${block.items.length}: ${block.items[value]?.title ?? ""}`);
    } else if (block.type === "choices" && typeof value === "string") {
      out.push(`picked: ${value}`);
    } else if (block.type === "chart" && isPicked(value)) {
      out.push(`picked on the chart: ${value.words}`);
    } else if ((block.type === "slider" || block.type === "stepper") && typeof value === "number") {
      out.push(`set ${block.label} to ${value}${block.unit ? ` ${block.unit}` : ""}`);
    } else if (block.type === "tabs") {
      const on = typeof value === "number" ? value : 0;
      const tab = block.items[on];
      if (typeof value === "number" && tab) out.push(`on tab ${tab.title}`);
      if (tab) out.push(...didWords(tab.blocks, did, `${key}.${on}.`));
    }
  });
  return out.map((line) => cut(line, DID));
}

/** What an answer shows, in at most 600 characters. */
export function showsOf(blocks: readonly Block[]): string {
  return cut(blocks.map(partWords).filter(Boolean).join(" | "), SHOWS);
}

/** Her answers on screen as the snapshot says them; undefined while none shows. */
export function seenOf(answers: Answers): BrainDeskAnswers | undefined {
  const ids = [
    ...(answers.open && answers.current ? [answers.current] : []),
    ...[...answers.out].reverse(),
  ].slice(0, 4);
  const seen = ids.flatMap((id): BrainDeskAnswer[] => {
    const answer = answers.get(id);
    if (!answer) return [];
    const did = didWords(answer.blocks, answer.did).slice(0, 8);
    return [
      {
        title: cut(answer.title, 80),
        position: answers.position(id),
        where: answers.isOut(id) ? "window" : "place",
        // Her numbers as the person sees them: every formula over where the sliders stand.
        shows: showsOf(resolved(answer.blocks, envOf(answer.blocks, answer.did))),
        ...(did.length ? { did } : {}),
      },
    ];
  });
  const [first, ...rest] = seen;
  return first ? { count: answers.list.length, seen: [first, ...rest] } : undefined;
}
