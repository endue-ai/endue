/**
 * Where the pace comes from (ADR 0627): the desk's own input (keys, presses, the wheel) and talking
 * to Eris, seen at most every ten seconds; looked at once a minute, its nudges become items of the
 * feed (source `pace`, high, lapsing after 30 minutes, no step). Only while its switch is on, which
 * it is not by default. Kept in the shell storage under `eris-pace`: times, never what was typed.
 * #1281's idle reading (input anywhere on the computer) feeds `input` the same way once it lands.
 */
import type { Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { feedText } from "./copy";
import { Pace } from "./pace";
import type { FeedItem } from "./types";

export const PACE_KEY = "eris-pace";
const MINUTE = 60_000;
/** Input closer together than this counts once. */
const SEEN_MS = 10_000;
/** How often the pace is looked at. */
const LOOK_MS = MINUTE;
/** A nudge not said by then is dropped. */
const LAPSE_MS = 30 * MINUTE;
const INPUT = ["keydown", "pointerdown", "wheel"] as const;

export interface PaceDeps {
  on(): boolean;
  /** The stretch's length, in minutes. */
  stretch(): number;
  /** The night hour, in minutes after midnight. */
  night(): number;
  take(item: FeedItem): void;
  every(ms: number, look: () => void): () => void;
}

type Ctx = Pick<ShellCtx, "store" | "wall" | "bridge">;

/** A duration in the person's words: hours and minutes. */
export function durationText(lang: Language, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return feedText(lang, "pace.hm", { h, m });
  if (h > 0) return feedText(lang, "pace.h", { h });
  return feedText(lang, "pace.m", { m });
}

/** Watch the pace; answers what stops it. */
export function watchPace(ctx: Ctx, deps: PaceDeps, doc?: Document): () => void {
  const lang = (): Language => ctx.store.get().lang;
  let pace: Pace | undefined;
  const early: number[] = [];
  let seen = Number.NEGATIVE_INFINITY;
  let dirty = false;
  let mounted = true;

  const input = () => {
    if (!deps.on()) return;
    const now = ctx.wall();
    if (now - seen < SEEN_MS) return;
    seen = now;
    dirty = true;
    if (pace) pace.input(now);
    else early.push(now);
  };

  const look = () => {
    if (!pace || !deps.on()) return;
    const now = ctx.wall();
    for (const nudge of pace.due(now, { stretch: deps.stretch(), night: deps.night() })) {
      dirty = true;
      const night = new Date(now);
      night.setHours(0, deps.night(), 0, 0);
      const time = new Intl.DateTimeFormat(lang(), { hour: "numeric", minute: "2-digit" });
      deps.take({
        key: nudge === "night" ? `pace:night:${now}` : `pace:stretch:${now}`,
        source: "pace",
        kind: nudge,
        importance: "high",
        line:
          nudge === "night"
            ? feedText(lang(), "pace.night", { time: time.format(night) })
            : feedText(lang(), "pace.stretch", { time: durationText(lang(), pace.stretchOf(now)) }),
        at: now,
        until: now + LAPSE_MS,
      });
    }
    if (dirty) {
      dirty = false;
      void ctx.bridge.storage.set(PACE_KEY, pace.toJSON()).catch(() => {});
    }
  };

  for (const kind of INPUT) doc?.addEventListener(kind, input, { capture: true, passive: true });
  const offs = [
    deps.every(LOOK_MS, look),
    ctx.store.watch(
      (s) => s.eris.state,
      (state) => {
        if (state === "listening" || state === "thinking") input();
      },
    ),
  ];
  void ctx.bridge.storage
    .get<unknown>(PACE_KEY)
    .catch(() => undefined)
    .then((kept) => {
      if (!mounted) return;
      pace = new Pace(kept);
      for (const at of early.splice(0)) pace.input(at);
    });

  return () => {
    mounted = false;
    for (const kind of INPUT) doc?.removeEventListener(kind, input, { capture: true });
    for (const off of offs) off();
    if (pace) void ctx.bridge.storage.set(PACE_KEY, pace.toJSON()).catch(() => {});
  };
}
