// What the display shows of the desk, in `just perf-motion --screen` alone (#898, #899; ADR 0417 and
// 0418): a window shaken for over a minute, and presses on two windows' title bars in turn, each on
// a desk at rest. For the record: nothing of it fails the gate. What the trace says of them is
// lib/motion-beat.ts.
import { setTimeout as delay } from "node:timers/promises";
import { displayRate, gripOf, type Line, shakes } from "./lib/motion.ts";
import { beat, presses } from "./lib/motion-beat.ts";
import { shell } from "./support/devtools.ts";
import { focus, type MotionDesk, shake, type WindowAt, windows } from "./support/motion-desk.ts";
import { focusWindow } from "./support/openers.ts";

export interface BeatConfig {
  durationMs: number;
  presses: number;
}

/** The windows with a title bar to grip, back to front, and where. */
const gripped = (all: readonly WindowAt[]) =>
  all.flatMap((w) => {
    const at = gripOf(w.rect, w.titleInsets);
    return at ? [{ id: w.id, at }] : [];
  });

/** Press the title bars of the two windows in front in turn, `times` in all, the desk at rest
 * before each; each brings its window in front of the other. */
async function pressInTurn(desk: MotionDesk, times: number): Promise<void> {
  const pair = gripped((await windows(desk.port)).windows).slice(-2);
  if (pair.length < 2) throw new Error("the desk has no two title bars to press in turn");
  const feed = (event: unknown) =>
    shell(desk.port, "compositor_input", { logical: true, events: [event] });
  await focus(desk.port);
  for (let i = 0; i < times; i++) {
    const [x = 0, y = 0] = pair[i % 2]?.at ?? [];
    await feed({ type: "pointerMoved", x, y });
    await delay(400);
    await feed({ type: "pointerButton", button: "left", pressed: true });
    await delay(60);
    await feed({ type: "pointerButton", button: "left", pressed: false });
    // Each comes elsewhere in the display's refresh than the one before.
    await delay(600 + ((i * 5) % 17));
  }
}

/** Shake `swing`'s window for `cfg.durationMs`, press `cfg.presses` times, and bring `window` back
 * in front, as the run had it. */
export async function runBeat(
  desk: MotionDesk,
  cfg: BeatConfig,
  swing: Record<string, unknown>,
  window: string,
): Promise<void> {
  await shake(desk, { ...swing, durationMs: cfg.durationMs, tag: "beat" });
  await pressInTurn(desk, cfg.presses);
  await focusWindow(desk, window);
  await delay(1_000);
}

/** What the trace says of the long shake, and of the presses after it, before the next shake. */
export function analyzeBeat(lines: readonly Line[]) {
  const all = shakes(lines);
  const i = all.findIndex((s) => s.tag === "beat");
  const long = all[i];
  if (!long) return undefined;
  const until = all[i + 1]?.pressed ?? Number.POSITIVE_INFINITY;
  return {
    swing: beat(lines, long, displayRate(lines)),
    press: presses(lines, long.done, until),
  };
}
