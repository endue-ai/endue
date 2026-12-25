/**
 * The readers her answer's parts are checked with (ADR 0875): each takes what a brain wrote and
 * where it stands, and gives it back clean or throws an Error that says what to change. Pure.
 */
export const MOST = {
  blocks: 12,
  items: 12,
  text: 2000,
  lead: 200,
  label: 80,
  value: 80,
  note: 120,
  say: 200,
  cell: 200,
  columns: 8,
  rows: 20,
  entries: 200,
  tabs: 5,
  inTab: 6,
  unit: 20,
  /** Sliders and steppers in one answer, and the lines a chart draws over a range. */
  vars: 6,
  lines: 5,
};

export type Obj = Record<string, unknown>;
export const isObject = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Text of at most `most` characters, trimmed; "" when absent. */
export function words(value: unknown, at: string, most: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Error(`${at} must be text.`);
  if (value.length > most) throw new Error(`${at} is longer than ${most} characters.`);
  return value.trim();
}

export function needed(value: unknown, at: string, most: number): string {
  const text = words(value, at, most);
  if (!text) throw new Error(`${at} is needed.`);
  return text;
}

export function number(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`${at} must be a number.`);
  return value;
}

/** A list of `least`..`most` items, each read by `read`. */
export function listOf<T>(
  value: unknown,
  at: string,
  least: number,
  most: number,
  read: (item: unknown, at: string) => T,
): T[] {
  if (!Array.isArray(value)) throw new Error(`${at} must be a list.`);
  if (value.length < least || value.length > most)
    throw new Error(`${at} holds ${least} to ${most} items.`);
  return value.map((item, i) => read(item, `${at}[${i}]`));
}

export const objectAt = (value: unknown, at: string, shape: string): Obj => {
  if (!isObject(value)) throw new Error(`${at} must be ${shape}.`);
  return value;
};

export function optional<T extends string>(value: unknown, at: string, choices: readonly T[]) {
  if (value === undefined || value === null) return undefined;
  if (!choices.includes(value as T)) throw new Error(`${at} is ${choices.join(", ")}.`);
  return value as T;
}
