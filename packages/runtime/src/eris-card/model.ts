/**
 * Her answer card as data (ADR 0637): what `desk.eris.card` takes, checked with a reason a brain can
 * act on, and the universal view (or page, one section per part) the card becomes when it is kept.
 * Pure.
 */
import type { AnyView, ChartKind } from "@endue-ai/bridge";

export const LIMITS = { title: 80, text: 2000, columns: 8, rows: 20, entries: 200, cell: 200 };
export const SECONDS = { least: 5, most: 300, usual: 30 };
const KINDS: readonly ChartKind[] = ["bar", "line", "sparkline"];

export type Cell = string | number | null;

export interface ChartEntry {
  title?: string;
  start?: string;
  group?: string;
  value: number;
}

export interface Card {
  title: string;
  text: string;
  table?: { columns: string[]; rows: Cell[][] };
  chart?: { kind: ChartKind; entries: ChartEntry[]; unit?: string };
  seconds: number;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function words(value: unknown, name: string, most: number): string {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new Error(`${name} must be text.`);
  if (value.length > most) throw new Error(`${name} is longer than ${most} characters.`);
  return value.trim();
}

function tableOf(value: unknown): Card["table"] {
  if (value === undefined) return undefined;
  if (!isObject(value) || !Array.isArray(value.columns) || !Array.isArray(value.rows))
    throw new Error("A table is { columns: [text], rows: [[text, number or null]] }.");
  const { columns, rows } = value;
  if (columns.length < 1 || columns.length > LIMITS.columns)
    throw new Error(`A table has 1 to ${LIMITS.columns} columns.`);
  if (rows.length > LIMITS.rows) throw new Error(`A table has at most ${LIMITS.rows} rows.`);
  const names = columns.map((name, i) => words(name, `table.columns[${i}]`, LIMITS.cell));
  const cells = rows.map((row, r) => {
    if (!Array.isArray(row) || row.length > names.length)
      throw new Error(`table.rows[${r}] must be a list of at most ${names.length} cells.`);
    return row.map((cell, c): Cell => {
      if (cell === null || (typeof cell === "number" && Number.isFinite(cell))) return cell;
      return words(cell, `table.rows[${r}][${c}]`, LIMITS.cell);
    });
  });
  return { columns: names, rows: cells };
}

function chartOf(value: unknown): Card["chart"] {
  if (value === undefined) return undefined;
  if (!isObject(value) || !Array.isArray(value.entries))
    throw new Error("A chart is { kind?, entries: [{ title?, start?, group?, value }], unit? }.");
  const kind = value.kind ?? "bar";
  if (!KINDS.includes(kind as ChartKind)) throw new Error("chart.kind is bar, line or sparkline.");
  const { entries } = value;
  if (entries.length < 1 || entries.length > LIMITS.entries)
    throw new Error(`A chart has 1 to ${LIMITS.entries} entries.`);
  const read = entries.map((entry, i): ChartEntry => {
    const at = `chart.entries[${i}]`;
    if (!isObject(entry)) throw new Error(`${at} must be { title?, start?, group?, value }.`);
    if (typeof entry.value !== "number" || !Number.isFinite(entry.value))
      throw new Error(`${at}.value must be a number.`);
    const out: ChartEntry = { value: entry.value };
    for (const role of ["title", "start", "group"] as const) {
      const text = words(entry[role], `${at}.${role}`, LIMITS.cell);
      if (text) out[role] = text;
    }
    return out;
  });
  const unit = words(value.unit, "chart.unit", 20);
  return { kind: kind as ChartKind, entries: read, ...(unit ? { unit } : {}) };
}

/** The card `args` describe, or an Error that says what to change. */
export function readCard(args: unknown): Card {
  if (args !== undefined && !isObject(args))
    throw new Error("desk.eris.card takes { title?, text?, table?, chart?, seconds? }.");
  const given = args ?? {};
  const title = words(given.title, "title", LIMITS.title);
  const text = words(given.text, "text", LIMITS.text);
  const table = tableOf(given.table);
  const chart = chartOf(given.chart);
  if (!text && !table && !chart)
    throw new Error("The card has nothing to show: give it text, a table or a chart.");
  const seconds = given.seconds ?? SECONDS.usual;
  if (
    !Number.isInteger(seconds) ||
    Number(seconds) < SECONDS.least ||
    Number(seconds) > SECONDS.most
  )
    throw new Error(`seconds must be a whole number from ${SECONDS.least} to ${SECONDS.most}.`);
  return {
    title,
    text,
    ...(table ? { table } : {}),
    ...(chart ? { chart } : {}),
    seconds: Number(seconds),
  };
}

/** A card's parts as universal views without an id: its text, its table as a list, its chart. */
export function sectionsOf(card: Card): Array<Record<string, unknown>> {
  const sections: Array<Record<string, unknown>> = [];
  if (card.text)
    sections.push({
      type: "text",
      source: { data: { entries: [{ id: "text", text: card.text }] } },
    });
  if (card.table) {
    const [, ...rest] = card.table.columns;
    const entries = card.table.rows.map((row, r) => {
      const entry: Record<string, unknown> = { id: `r${r + 1}`, title: String(row[0] ?? "") };
      row.forEach((cell, c) => {
        if (c > 0 && cell !== null) entry[`c${c + 1}`] = cell;
      });
      return entry;
    });
    const fields = rest.map((label, i) => ({ label, value: `{c${i + 2}}` }));
    sections.push({ type: "list", source: { data: { entries } }, fields });
  }
  if (card.chart) {
    const entries = card.chart.entries.map((entry, i) => ({ id: `p${i + 1}`, ...entry }));
    sections.push({
      type: "chart",
      options: { chart: card.chart.kind },
      source: { data: { entries } },
    });
  }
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
