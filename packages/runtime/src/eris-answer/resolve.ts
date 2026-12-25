/**
 * An answer's numbers as they stand now (ADR 0889): the value of each slider and stepper (the
 * person's, where they moved it), and the parts with every formula worked out over those values:
 * what is drawn, what a kept card holds and what Eris is told. A formula with no number shows a
 * dash, and a chart leaves that entry out. `varsOf` is the same values kept live for one drawing
 * of an answer. Pure.
 */
import type { Did } from "./answers";
import type { Block, Cell, Chart, Control, Value } from "./blocks";
import { type Env, formulaOf, isFormula, numberOf } from "./formula";
import { MOST } from "./read";
import { isSpoken } from "./spoken";
import { formulasIn, snap } from "./vars-read";

export const DASH = "—";

export type ControlBlock = Extract<Block, { type: "slider" | "stepper" }>;

/** The sliders and steppers of an answer, each with the part it is (`3`, or `2.1.0` in a tab). */
export function controlsOf(
  blocks: readonly Block[],
  at = "",
): Array<{ part: string; block: ControlBlock }> {
  return blocks.flatMap((block, i) => {
    const part = `${at}${i}`;
    if (block.type === "slider" || block.type === "stepper") return [{ part, block }];
    if (block.type !== "tabs") return [];
    return block.items.flatMap((tab, t) => controlsOf(tab.blocks, `${part}.${t}.`));
  });
}

/** A control's value: what the person set, on its steps and within its ends, else its own. */
export function controlValue(block: Control, kept: Did[string] | undefined): number {
  return typeof kept === "number" && Number.isFinite(kept) ? snap(kept, block) : block.value;
}

/** The answer's names and their values now. */
export function envOf(blocks: readonly Block[], did: Did): Record<string, number> {
  const env: Record<string, number> = {};
  for (const { part, block } of controlsOf(blocks))
    env[block.name] = controlValue(block, did[part]);
  return env;
}

const shown = (value: number): number | string => (Number.isNaN(value) ? DASH : value);

/**
 * A formula's value, or null where the text is not a formula of this answer: it does not read,
 * or reads a name no control here has. Words that only start with "=" ("=SUM(B1:B5)", said in an
 * answer about a spreadsheet) stay the words they are.
 */
function read(text: string, env: Env): number | null {
  try {
    const formula = formulaOf(text);
    return formula.names.every((name) => Object.hasOwn(env, name)) ? formula.of(env) : null;
  } catch {
    return null;
  }
}

function worth<T extends Value | Cell>(value: T, env: Env): T | number | string {
  if (!isFormula(value)) return value;
  const number = read(value, env);
  return number === null ? value : shown(number);
}

export interface SolidEntry {
  title?: string;
  start?: string;
  group?: string;
  value: number;
}
/** A chart whose every value is a number: its entries as given, or its lines over its range. */
export type SolidChart = Omit<Chart, "entries" | "each" | "lines"> & { entries: SolidEntry[] };

const tidy = (value: number) => Number(value.toFixed(6));

/** A chart's entries worked out over `env`; an entry or a point with no number is left out. */
export function solidChart(block: Chart, env: Env): SolidChart {
  const { each, lines, entries, ...rest } = block;
  if (!each || !lines?.length) {
    const solid = entries.flatMap((entry): SolidEntry[] => {
      const value = numberOf(entry.value, env);
      return Number.isNaN(value) ? [] : [{ ...entry, value }];
    });
    return { ...rest, entries: solid };
  }
  const from = numberOf(each.from, env);
  const to = numberOf(each.to, env);
  let step = each.step === undefined ? 1 : numberOf(each.step, env);
  if (Number.isNaN(from) || Number.isNaN(to) || !(step > 0) || to < from)
    return { ...rest, entries: [] };
  // No more points than a chart holds entries: a long range is drawn in wider steps.
  const most = Math.max(2, Math.floor(MOST.entries / lines.length));
  let count = Math.floor((to - from) / step + 1e-9) + 1;
  if (count > most) {
    step = (to - from) / (most - 1);
    count = most;
  }
  const solid: SolidEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    const x = tidy(from + i * step);
    for (const line of lines) {
      const value = numberOf(line.value, { ...env, [each.name]: x });
      if (Number.isNaN(value)) continue;
      solid.push({
        title: `${x}${each.unit ?? ""}`,
        ...(line.group ? { group: line.group } : {}),
        value,
      });
    }
  }
  return { ...rest, entries: solid };
}

/** One part with every formula worked out over `env`. */
export function resolveBlock(block: Block, env: Env): Block {
  if (isSpoken(block)) return block;
  switch (block.type) {
    case "stat":
      return { ...block, value: worth(block.value, env) };
    case "stats":
      return { ...block, items: block.items.map((s) => ({ ...s, value: worth(s.value, env) })) };
    case "rows":
      return { ...block, items: block.items.map((r) => ({ ...r, value: worth(r.value, env) })) };
    case "table":
      return { ...block, rows: block.rows.map((row) => row.map((cell) => worth(cell, env))) };
    case "chart":
      return solidChart(block, env);
    case "progress": {
      const value = numberOf(block.value, env);
      const max = numberOf(block.max, env);
      return { ...block, value: Number.isNaN(value) ? 0 : value, max: max > 0 ? max : 1 };
    }
    case "tabs":
      return {
        ...block,
        items: block.items.map((tab) => ({ ...tab, blocks: resolved(tab.blocks, env) })),
      };
    case "slider":
    case "stepper":
      return {
        ...block,
        value: Object.hasOwn(env, block.name) ? Number(env[block.name]) : block.value,
      };
    default:
      return block;
  }
}

/** The parts with every formula worked out over `env`. */
export function resolved(blocks: readonly Block[], env: Env): Block[] {
  return blocks.map((block) => resolveBlock(block, env));
}

/** Whether a part reads a formula, and so is drawn again when a slider or a stepper moves. */
export const hasFormula = (block: Block): boolean => formulasIn([block]).length > 0;

/** An answer's names and values for one drawing of it: set by its controls, heard by its parts. */
export interface Vars {
  env(): Env;
  set(name: string, value: number): void;
  /** Call `heard` after a value changed; the function it returns stops that. */
  on(heard: () => void): () => void;
  /**
   * The answer's parts changed: its names and values anew. A control that stands as it stood
   * keeps where the person has it, kept with the answer or not yet.
   */
  reset(blocks: readonly Block[], did: Did): void;
}

export function varsOf(blocks: readonly Block[], did: Did): Vars {
  let env = envOf(blocks, did);
  const standing = (all: readonly Block[]) =>
    new Map(controlsOf(all).map(({ block }) => [block.name, JSON.stringify(block)]));
  let controls = standing(blocks);
  const heard = new Set<() => void>();
  return {
    env: () => env,
    reset(all, kept) {
      const next = envOf(all, kept);
      const now = standing(all);
      for (const [name, control] of now)
        if (controls.get(name) === control && Object.hasOwn(env, name))
          next[name] = Number(env[name]);
      const same = JSON.stringify(next) === JSON.stringify(env);
      env = next;
      controls = now;
      if (!same) for (const each of [...heard]) each();
    },
    set(name, value) {
      if (env[name] === value) return;
      env[name] = value;
      for (const each of [...heard]) each();
    },
    on(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
  };
}
