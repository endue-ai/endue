/**
 * Her answer card as data (ADR 0637, ADR 0875): what `desk.eris.card` takes, checked with a reason
 * a brain can act on, and the universal view (or page, one section per part) the card becomes when
 * it is kept. A card is a template's data (the quick tier), parts composed (the detailed tier), or
 * the first card's text, table and chart, each made into parts. Pure.
 */
import type { AnyView } from "@endue-ai/bridge";
import { type Block, chartOf, isObject, MOST, tableOf, words } from "../eris-answer/blocks";
import { type Dropped, readBlocksLoose } from "../eris-answer/loose";
import { envOf, resolved } from "../eris-answer/resolve";
import { showsOf } from "../eris-answer/seen";
import { fromTemplate } from "../eris-answer/templates";
import { checkVars } from "../eris-answer/vars-read";

export const LIMITS = { title: 80, text: MOST.text, columns: MOST.columns, rows: MOST.rows };
export const SECONDS = { least: 5, most: 300 };
/** How long a card stays open untouched: a template's shorter than parts composed. */
export const USUAL = { template: 30, blocks: 60 };

export interface Card {
  title: string;
  blocks: Block[];
  tier: "template" | "blocks";
  seconds: number;
  /** The composed parts that did not read and were left out, with why (ADR 0890). */
  dropped?: Dropped[];
}

const SHAPE =
  "desk.eris.card takes { title?, template?, data?, blocks?, text?, table?, chart?, seconds? }.";

/** The card `args` describe, or an Error that says what to change. */
export function readCard(args: unknown): Card {
  if (args !== undefined && !isObject(args)) throw new Error(SHAPE);
  const given = args ?? {};
  const title = words(given.title, "title", LIMITS.title);
  const blocks: Block[] = [];
  if (given.template !== undefined) blocks.push(...fromTemplate(given.template, given.data));
  else if (given.data !== undefined) throw new Error("data goes with a template.");
  // One composed part that does not read is left out; the others are the card.
  const loose = given.blocks === undefined ? undefined : readBlocksLoose(given.blocks);
  if (loose) blocks.push(...loose.blocks);
  const text = words(given.text, "text", LIMITS.text);
  if (text) blocks.push({ type: "text", text });
  if (given.table !== undefined) {
    if (!isObject(given.table))
      throw new Error("A table is { columns: [text], rows: [[text, number or null]] }.");
    blocks.push(tableOf(given.table, "table"));
  }
  if (given.chart !== undefined) {
    if (!isObject(given.chart))
      throw new Error(
        "A chart is { kind?, entries: [{ title?, start?, group?, value }], unit?, source?, highlight? }, or each with lines in place of entries.",
      );
    blocks.push(chartOf(given.chart, "chart"));
  }
  if (!blocks.length)
    throw new Error(
      "The card has nothing to show: give it a template with its data, blocks, or text, a table or a chart.",
    );
  if (blocks.length > MOST.blocks) throw new Error(`A card holds at most ${MOST.blocks} parts.`);
  // A template's parts and composed ones are one answer: their names hold together.
  checkVars(blocks, "card");
  const tier = given.blocks !== undefined ? "blocks" : "template";
  const seconds = given.seconds ?? USUAL[tier];
  if (
    !Number.isInteger(seconds) ||
    Number(seconds) < SECONDS.least ||
    Number(seconds) > SECONDS.most
  )
    throw new Error(`seconds must be a whole number from ${SECONDS.least} to ${SECONDS.most}.`);
  const dropped = loose?.dropped ?? [];
  return { title, blocks, tier, seconds: Number(seconds), ...(dropped.length ? { dropped } : {}) };
}

/** A part as Markdown, for a kept page: what it shows, in words. */
function markdownOf(block: Block): string {
  switch (block.type) {
    case "lead":
      return `**${block.text}**`;
    case "text":
      return block.text;
    case "list":
      return block.items
        .map((item, i) => (block.ordered ? `${i + 1}. ${item}` : `- ${item}`))
        .join("\n");
    case "checklist":
      return block.items.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`).join("\n");
    case "steps":
      return block.items
        .map((s, i) => `${i + 1}. **${s.title}**${s.text ? ` ${s.text}` : ""}`)
        .join("\n");
    case "rows":
      return block.items.map((r) => `- ${r.label}: ${r.value}`).join("\n");
    case "compare":
      return block.items
        .map(
          (c) => `**${c.title}**${c.best ? " ★" : ""}\n${c.points.map((p) => `- ${p}`).join("\n")}`,
        )
        .join("\n\n");
    default:
      return showsOf([block]);
  }
}

/** A card's parts as universal views without an id: its words as text, a table as a list, a chart. */
export function sectionsOf(card: Card): Array<Record<string, unknown>> {
  const sections: Array<Record<string, unknown>> = [];
  let said: string[] = [];
  const flush = () => {
    if (!said.length) return;
    const n = sections.filter((s) => s.type === "text").length;
    const id = n ? `text${n + 1}` : "text";
    sections.push({
      type: "text",
      source: { data: { entries: [{ id, text: said.join("\n\n") }] } },
    });
    said = [];
  };
  // A view holds numbers, not formulas: each as it stands where the sliders start.
  for (const block of resolved(card.blocks, envOf(card.blocks, {}))) {
    if (block.type === "table") {
      flush();
      const [, ...rest] = block.columns;
      const entries = block.rows.map((row, r) => {
        const entry: Record<string, unknown> = { id: `r${r + 1}`, title: String(row[0] ?? "") };
        row.forEach((cell, c) => {
          if (c > 0 && cell !== null) entry[`c${c + 1}`] = cell;
        });
        return entry;
      });
      const fields = rest.map((label, i) => ({ label, value: `{c${i + 2}}` }));
      sections.push({ type: "list", source: { data: { entries } }, fields });
    } else if (block.type === "chart") {
      flush();
      const entries = block.entries.map((entry, i) => ({ id: `p${i + 1}`, ...entry }));
      sections.push({
        type: "chart",
        options: { chart: block.kind },
        source: { data: { entries } },
      });
    } else if (block.type === "tabs") {
      for (const tab of block.items) said.push(`### ${tab.title}`, ...tab.blocks.map(markdownOf));
    } else if (block.type !== "actions") said.push(markdownOf(block));
  }
  flush();
  return sections;
}

/** The card as the view it is kept as: one part a universal view, several a page. */
export function keptView(
  card: Card,
  meta: { id: string; title: string; createdAt: string },
): AnyView {
  const provenance = { author: "eris", createdAt: meta.createdAt };
  const sections = sectionsOf(card);
  const [only] = sections;
  // The shapes the spec's schema checks (keep.test.ts): a universal view, or a page of them.
  const view =
    sections.length === 1 && only
      ? { id: meta.id, title: meta.title, ...only, provenance }
      : { id: meta.id, title: meta.title, sections, provenance };
  return view as unknown as AnyView;
}
