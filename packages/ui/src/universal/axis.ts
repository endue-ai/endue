// A chart's value axis (ADR 0887): a few round numbers that hold every value, so a bar's height or
// a line's rise can be read against them. Pure.

export interface Axis {
  /** The lowest tick: at or under the least value. */
  min: number;
  /** The highest tick: at or over the most. */
  max: number;
  /** The ticks from min to max, evenly apart. */
  ticks: number[];
}

/**
 * Ticks over `min`..`max` in steps of 1, 2 or 5 times a power of ten, the smallest step that
 * needs at most `most` of them between the two; a chart whose values are all one number still
 * gets a step above it.
 */
export function axisOf(min: number, max: number, most = 4): Axis {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(span)) return axisOf(min, min + 1, 1);
  const raw = span / most;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 5].find((m) => m * power >= raw * (1 - 1e-9)) ?? 10) * power;
  const digits = Math.max(0, -Math.floor(Math.log10(step)));
  const round = (value: number) => Number(value.toFixed(digits));
  const first = Math.floor(min / step + 1e-9);
  const last = Math.ceil(max / step - 1e-9);
  const ticks: number[] = [];
  for (let n = first; n <= last; n += 1) ticks.push(round(n * step));
  return { min: ticks[0] ?? min, max: ticks.at(-1) ?? max, ticks };
}
