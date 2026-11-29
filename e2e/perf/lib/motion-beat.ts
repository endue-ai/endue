// What the display showed (#898, #899; ADR 0417 and 0418), from the frame trace of a desk on a real
// screen: when each frame was shown (`shown` lines) against when the display refreshed (`refresh`
// lines), over a long swing; and how long a press took to be seen. Pure: motion-beat.test.ts.
import type { Line, Shake } from "./motion.ts";
import { median, percentile } from "./stats.ts";

/** Times in milliseconds, at two decimals: the median, the 95th percentile and the most. */
export interface Spread {
  p50: number;
  p95: number;
  max: number;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function spread(values: readonly number[]): Spread | undefined {
  if (values.length === 0) return undefined;
  const at = (q: number) => round(percentile(values, q), 2);
  return { p50: at(0.5), p95: at(0.95), max: round(Math.max(...values), 2) };
}

/** The display's own clock: its refreshes, and how far apart they are. */
export interface Clock {
  refreshes: number[];
  every: number;
}

/** The refreshes the `refresh` lines name between `from` and `to`, those the display link told
 * nothing of put in; `undefined` with too few to count on. `hz` is the rate the desk draws at, which
 * is none faster than the display's: a link that tells less often leaves refreshes out. */
export function displayClock(
  lines: readonly Line[],
  from: number,
  to: number,
  hz: number,
): Clock | undefined {
  const told = lines
    .filter((l) => l.e === "refresh" && l.f.at >= from && l.f.at <= to)
    .map((l) => l.f.at as number)
    .sort((a, b) => a - b);
  if (told.length < 10) return undefined;
  const gap = median(told.slice(1).map((at, i) => at - (told[i] as number)));
  const one = gap / Math.max(1, Math.round((gap * hz) / 1000));
  const refreshes: number[] = [];
  for (const at of told) {
    const last = refreshes.at(-1);
    const apart = last === undefined ? 1 : Math.round((at - last) / one);
    if (apart < 1) continue;
    for (let k = 1; k < apart; k++) {
      refreshes.push((last as number) + ((at - (last as number)) * k) / apart);
    }
    refreshes.push(at);
  }
  const span = (refreshes.at(-1) as number) - (refreshes[0] as number);
  return { refreshes, every: span / (refreshes.length - 1) };
}

/** When each frame was shown, by its number: `null` for one that never was. */
export function shownAt(lines: readonly Line[]): Map<number, number | null> {
  const shown = lines.filter((l) => l.e === "shown");
  return new Map(shown.map((l) => [l.f.n as number, l.f.at as number | null]));
}

/** A long swing on the display. */
export interface Beat {
  seconds: number;
  /** The frames presented. */
  frames: number;
  /** A refresh of the display, and a frame of the desk's beat, both as they ran. */
  refreshMs: number;
  frameMs: number;
  /** How far the desk's beat gets from the display's in a minute: behind it when above zero. */
  driftMsPerMinute: number;
  /** Frames not one interval after the last: the beat started again. */
  restarts: number;
  /** The display's refreshes from the first frame shown to the last, */
  refreshes: number;
  /** those that showed no new frame, */
  empty: number;
  /** those that a second frame came to, */
  doubled: number;
  /** and the frames that were never shown. */
  unseen: number;
  /** From a frame's layout, which reads the pointer, to the display. */
  toDisplay?: Spread;
}

/** The middle of `swing`, `settle` milliseconds after its start and before its end. */
const within = (swing: readonly [number, number], settle: number): [number, number] => [
  swing[0] + settle,
  swing[1] - settle,
];

/**
 * The swing of `shake` on the display, its first and last second left out; `hz` the rate the desk
 * draws at. `undefined` without a display link's refreshes or a frame shown, as off screen. `lines`
 * is the whole trace: the last frames are shown after the shake's end.
 */
export function beat(lines: readonly Line[], shake: Shake, hz: number): Beat | undefined {
  const [from, to] = within(shake.swing, 1000);
  const clock = displayClock(lines, from - 200, to + 200, hz);
  const frames = lines.filter((l) => l.e === "frame" && l.f.shown && l.t >= from && l.t <= to);
  if (!clock || frames.length === 0) return undefined;
  const { refreshes, every } = clock;
  const shown = shownAt(lines);
  const seen = frames.flatMap((l) => {
    const at = shown.get(l.f.n);
    return typeof at === "number" ? [{ at, laidOut: l.t - (l.f.tickMs as number) }] : [];
  });
  if (seen.length === 0) return undefined;
  // The refresh each frame was shown at: the nearest.
  const first = refreshes[0] as number;
  const slots = seen.map(({ at }) => {
    let i = Math.min(refreshes.length - 1, Math.max(0, Math.round((at - first) / every)));
    const off = (k: number) => Math.abs((refreshes[k] ?? Number.POSITIVE_INFINITY) - at);
    while (off(i + 1) < off(i)) i++;
    while (off(i - 1) < off(i)) i--;
    return i;
  });
  const taken = new Set(slots);
  const span = Math.max(...slots) - Math.min(...slots) + 1;
  // The beat's own frame, which need not be a whole part of a second: the steady steps' mean.
  const beats = frames.flatMap((l) => (typeof l.f.slot === "number" ? [l.f.slot as number] : []));
  const steps = beats.slice(1).map((at, i) => at - (beats[i] as number));
  const kept = steps.filter((step) => Math.abs(step - 1000 / hz) <= 0.5);
  const frameMs = kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 1000 / hz;
  return {
    seconds: round((to - from) / 1000, 1),
    frames: frames.length,
    refreshMs: round(every, 5),
    frameMs: round(frameMs, 5),
    driftMsPerMinute: round((frameMs - every) * (60_000 / every), 2),
    restarts: steps.length - kept.length,
    refreshes: span,
    empty: span - taken.size,
    doubled: slots.length - taken.size,
    unseen: frames.length - seen.length,
    toDisplay: spread(seen.map(({ at, laidOut }) => at - laidOut)),
  };
}

/**
 * From each press heard between `from` and `to` to the display: the first frame that began after
 * it, where one was shown before the next press.
 */
export function presses(
  lines: readonly Line[],
  from: number,
  to: number,
): (Spread & { tries: number; seen: number }) | undefined {
  const shown = shownAt(lines);
  const frames = lines.filter((l) => l.e === "frame" && l.f.shown);
  const heard = lines.filter((l) => l.e === "button" && l.f.pressed && l.t >= from && l.t <= to);
  const took = heard.flatMap((press, i) => {
    const until = heard[i + 1]?.t ?? to;
    const frame = frames.find((l) => l.t - (l.f.tickMs as number) >= press.t && l.t < until);
    const at = frame && shown.get(frame.f.n);
    return typeof at === "number" ? [at - press.t] : [];
  });
  const all = spread(took);
  return all && { tries: heard.length, seen: took.length, ...all };
}
