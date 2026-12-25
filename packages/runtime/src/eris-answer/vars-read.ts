/**
 * What an answer's sliders, steppers and formulas are checked with (ADR 0889): a control names a
 * number the person changes; a formula may read only the names its answer's controls have (and,
 * on a chart's line, its range's own). Each refusal says where and what to change. Pure.
 */
import type { Block, Chart, Control, Each, Line, Num } from "./blocks";
import { formulaOf, isFormula, isName } from "./formula";
import { MOST, needed, number, type Obj, objectAt, words } from "./read";
import { isSpoken } from "./spoken";

const NAME = "is a word of letters, digits and _ that formulas read: months";
const STEPS = 10_000;

/** A formula's text, checked to read. */
export function formulaAt(value: string, at: string): string {
  try {
    formulaOf(value);
  } catch (error) {
    throw new Error(`${at} ${(error as Error).message} A formula is "=monthly * months".`);
  }
  return value;
}

/** A number, or a formula that makes one. */
export function numOf(value: unknown, at: string): Num {
  return isFormula(value) ? formulaAt(value, at) : number(value, at);
}

const decimals = (n: number) => Math.min((String(n).split(".")[1] ?? "").length, 10);

/** `value` on the nearest step from the least, within least and most, without a float's noise. */
export function snap(value: number, c: Pick<Control, "min" | "max" | "step">): number {
  const steps = Math.round((Math.min(Math.max(value, c.min), c.max) - c.min) / c.step);
  const digits = Math.max(decimals(c.step), decimals(c.min));
  return Math.min(c.max, Number((c.min + steps * c.step).toFixed(digits)));
}

/** A slider's or a stepper's fields. A stepper counts from 0 by ones unless it says otherwise. */
export function controlOf(o: Obj, at: string, kind: "slider" | "stepper"): Control {
  if (!isName(o.name)) throw new Error(`${at}.name ${NAME}.`);
  const label = needed(o.label, `${at}.label`, MOST.label);
  const counts = kind === "stepper";
  const min = o.min === undefined && counts ? 0 : number(o.min, `${at}.min`);
  const max = o.max === undefined && counts ? 9999 : number(o.max, `${at}.max`);
  if (!(max > min)) throw new Error(`${at}.max must be above its min.`);
  const whole = Number.isInteger(min) && Number.isInteger(max) && max - min >= 2;
  const usual = counts || whole ? 1 : (max - min) / 100;
  const step = o.step === undefined ? usual : number(o.step, `${at}.step`);
  if (!(step > 0)) throw new Error(`${at}.step must be above 0.`);
  if ((max - min) / step > STEPS)
    throw new Error(`${at} has more than ${STEPS} steps from its min to its max.`);
  const value = snap(number(o.value, `${at}.value`), { min, max, step });
  const unit = words(o.unit, `${at}.unit`, MOST.unit);
  return { name: o.name, label, value, min, max, step, ...(unit ? { unit } : {}) };
}

/** The range a chart draws its lines over. */
export function eachOf(value: unknown, at: string): Each {
  const o = objectAt(value, at, "{ name, from, to, step?, unit? }");
  if (!isName(o.name)) throw new Error(`${at}.name ${NAME}.`);
  const unit = words(o.unit, `${at}.unit`, MOST.unit);
  return {
    name: o.name,
    from: numOf(o.from, `${at}.from`),
    to: numOf(o.to, `${at}.to`),
    ...(o.step === undefined ? {} : { step: numOf(o.step, `${at}.step`) }),
    ...(unit ? { unit } : {}),
  };
}

/** One line over a chart's range. */
export function lineOf(value: unknown, at: string, each: Each): Line {
  const o = objectAt(value, at, "{ group?, value }");
  if (!isFormula(o.value))
    throw new Error(`${at}.value is a formula over ${each.name}: "=rate * ${each.name}".`);
  const group = words(o.group, `${at}.group`, MOST.cell);
  return { value: formulaAt(o.value, `${at}.value`), ...(group ? { group } : {}) };
}

/** A refusal that belongs to one of the answer's top parts (from 0), so that part alone can go. */
export class PartError extends Error {
  constructor(
    readonly part: number,
    message: string,
  ) {
    super(message);
  }
}

interface Found {
  at: string;
  text: string;
  /** The top part it stands in, from 0. */
  top: number;
  /** The range's name, which a chart's line reads beside the controls'. */
  own?: string;
}

function chartFormulas(block: Chart, at: string, top: number): Found[] {
  const found: Found[] = [];
  const add = (value: unknown, where: string, own?: string) => {
    if (isFormula(value)) found.push({ at: where, text: value, top, ...(own ? { own } : {}) });
  };
  block.entries.forEach((entry, i) => {
    add(entry.value, `${at}.entries[${i}].value`);
  });
  if (block.each) {
    for (const end of ["from", "to", "step"] as const) add(block.each[end], `${at}.each.${end}`);
    (block.lines ?? []).forEach((line, i) => {
      add(line.value, `${at}.lines[${i}].value`, block.each?.name);
    });
  }
  return found;
}

/** How a top part is numbered in a refusal: as it stands, or where it stood before others left. */
type Numbered = (index: number) => number;
const asIs: Numbered = (index) => index;

/** Every formula of `blocks`, with where it stands. */
export function formulasIn(
  blocks: readonly Block[],
  at = "blocks",
  numbered: Numbered = asIs,
  within?: number,
): Found[] {
  return blocks.flatMap((block, i): Found[] => {
    const top = within ?? i;
    const here = `${at}[${within === undefined ? numbered(i) : i}]`;
    const one = (value: unknown, where: string): Found[] =>
      isFormula(value) ? [{ at: where, text: value, top }] : [];
    // Rows and tables laid out from her words hold what she said, not formulas.
    if (isSpoken(block)) return [];
    switch (block.type) {
      case "stat":
        return one(block.value, `${here}.value`);
      case "stats":
      case "rows":
        return block.items.flatMap((item, n) => one(item.value, `${here}.items[${n}].value`));
      case "table":
        return block.rows.flatMap((row, r) =>
          row.flatMap((cell, c) => one(cell, `${here}.rows[${r}][${c}]`)),
        );
      case "progress":
        return [...one(block.value, `${here}.value`), ...one(block.max, `${here}.max`)];
      case "chart":
        return chartFormulas(block, here, top);
      case "tabs":
        return block.items.flatMap((tab, t) =>
          formulasIn(tab.blocks, `${here}.items[${t}].blocks`, asIs, top),
        );
      default:
        return [];
    }
  });
}

function controlsIn(
  blocks: readonly Block[],
  at: string,
  numbered: Numbered,
  within?: number,
): Array<{ name: string; at: string; top: number }> {
  return blocks.flatMap((block, i) => {
    const top = within ?? i;
    const here = `${at}[${within === undefined ? numbered(i) : i}]`;
    if (block.type === "slider" || block.type === "stepper")
      return [{ name: block.name, at: here, top }];
    if (block.type !== "tabs") return [];
    return block.items.flatMap((tab, t) =>
      controlsIn(tab.blocks, `${here}.items[${t}].blocks`, asIs, top),
    );
  });
}

/**
 * The answer's names hold together: each slider and stepper has a name of its own, six at most,
 * and every formula reads only those names (a chart's line its range's too). What fails is a
 * PartError that names its top part.
 */
export function checkVars(
  blocks: readonly Block[],
  at = "blocks",
  numbered: Numbered = asIs,
): void {
  const controls = controlsIn(blocks, at, numbered);
  const names = new Map<string, string>();
  for (const [n, control] of controls.entries()) {
    if (n >= MOST.vars)
      throw new PartError(control.top, `${at} holds at most ${MOST.vars} sliders and steppers.`);
    const first = names.get(control.name);
    if (first)
      throw new PartError(
        control.top,
        `${control.at}.name is ${control.name}, the name of ${first} too.`,
      );
    names.set(control.name, control.at);
  }
  for (const found of formulasIn(blocks, at, numbered)) {
    if (found.own && names.has(found.own))
      throw new PartError(
        found.top,
        `${found.at} is over ${found.own}, the name of ${names.get(found.own)} too.`,
      );
    const known = [...names.keys(), ...(found.own ? [found.own] : [])];
    const unknown = formulaOf(found.text).names.filter((name) => !known.includes(name));
    if (unknown.length === 0) continue;
    const have = known.length
      ? `the names here are ${known.join(", ")}`
      : "the answer has no slider or stepper to name it";
    throw new PartError(found.top, `${found.at} reads ${unknown.join(", ")}; ${have}.`);
  }
}
