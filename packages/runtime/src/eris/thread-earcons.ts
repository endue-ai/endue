/**
 * The sounds of her threads (ADR 0791, after ADR 0602): a soft tick when a thread reaches its place,
 * two soft notes when a line comes back along it, a low tone when one is cut. Quieter than her other
 * earcons, at most one each `GAP_MS` (the most telling of those due at once: cut, then a line, then
 * a reach), none while she or the person speaks, none while her work display is off, and only the
 * cut tone while it is calm. `desk.eris.earcons` turns them off with the rest (`earcons.ts`).
 * Reduced motion keeps them: they are how the work is heard when nothing moves.
 */
import type { AttentionState } from "@endue-ai/bridge";
import type { AudioLevels } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import type { Earcon } from "./earcons";
import type { TalkPhase } from "./talk";
import type { ErisThread } from "./threads";
import { type Intensity, intensityOf, touchesThreads } from "./threads-settings";

export type ThreadEarcon = Extract<Earcon, "reached" | "value" | "cut">;

/** The least time between two thread sounds (ms). */
export const GAP_MS = 400;
/** Her voice louder than this in any band is her speaking. */
const VOICE = 0.04;
/** Which sound wins when several are due at once. */
const RANK: readonly ThreadEarcon[] = ["cut", "value", "reached"];

type Seen = Pick<ErisThread, "phase" | "gist">;

/** What changed on `t` since it was `was`, as a sound, if any. */
function soundOf(t: Seen, was: Seen | undefined): ThreadEarcon | undefined {
  if (t.phase === "cut" && was?.phase !== "cut") return "cut";
  if (t.gist && t.gist !== was?.gist) return "value";
  const arrived = t.phase === "on" && (was === undefined || was.phase === "out");
  return arrived ? "reached" : undefined;
}

export interface ThreadEarcons {
  /** Her threads now, at `now`: play what their change calls for, if anything may sound. */
  update(
    threads: readonly ErisThread[],
    now: number,
    how: { intensity: Intensity; quiet: boolean },
  ): void;
}

export function threadEarcons(play: (earcon: ThreadEarcon) => void): ThreadEarcons {
  let seen = new Map<string, Seen>();
  let last = Number.NEGATIVE_INFINITY;
  return {
    update(threads, now, { intensity, quiet }) {
      const due = new Set<ThreadEarcon>();
      for (const t of threads) {
        const sound = soundOf(t, seen.get(t.id));
        if (sound) due.add(sound);
      }
      seen = new Map(threads.map((t) => [t.id, { phase: t.phase, gist: t.gist }]));
      if (intensity === "off" || quiet || now - last < GAP_MS) return;
      const sound = RANK.find((s) => due.has(s) && (intensity === "rich" || s === "cut"));
      if (!sound) return;
      last = now;
      play(sound);
    },
  };
}

/** Whether she or the person speaks now: a spoken turn's voice, her voice heard, or theirs. */
export function speaking(phase: TalkPhase, levels?: AudioLevels, attention?: AttentionState) {
  if (phase === "listening" || phase === "speaking" || phase === "asking") return true;
  if (attention?.active.includes("speaking")) return true;
  return !!levels?.eris.some((band) => band > VOICE);
}

/** Play her threads' sounds through `play` as they change; returns the end. */
export function mountThreadEarcons(
  ctx: Pick<ShellCtx, "store" | "ticker"> &
    Partial<Pick<ShellCtx, "runtime" | "attention" | "bridge">>,
  play: (earcon: ThreadEarcon) => void,
  phase: () => TalkPhase,
): () => void {
  const sounds = threadEarcons(play);
  const settings = ctx.runtime?.settings;
  const update = () =>
    sounds.update(ctx.store.get().erisThreads, ctx.ticker.now(), {
      intensity: intensityOf(settings),
      quiet: speaking(phase(), ctx.bridge?.audio?.levels?.(), ctx.attention?.now()),
    });
  const offStore = ctx.store.watch((s) => [s.erisThreads], update);
  const offSettings = settings?.onChange?.((keys) => {
    if (touchesThreads(keys)) update();
  });
  return () => {
    offStore();
    offSettings?.();
  };
}
