/**
 * The Today card opens by itself (ADR 0813): once a day, at the first moment from 05:00 until noon
 * that allows it, and once at any hour the first time the desk shows with the card installed (right
 * after the first run, or after the update that brought it). A moment allows it while the page
 * shows, no overlay covers the desk (the first run, its welcome back, the palette), the screen is
 * not locked or away, nothing is shared, presented or in a meeting, and the person is not talking to
 * Eris or writing to her; it waits for the desk's start, then until no overlay has shown for
 * SETTLE_MS. The card's own switch (`desk.day.morning { on }`, the card's footer) turns
 * it off and on again; asked with no `on` it answers whether it is on. What it last opened on and
 * whether it is off live in the shell's storage, so a later start remembers.
 */
import { dayOf } from "../eris/manner";
import { awayNow, signalsOf, watchRoom } from "../feed/room";
import type { ShellCtx } from "../shell/context";

/** The card's app (apps/day). */
export const DAY_APP = "endue.day";
/** The command that switches the morning opening, and answers whether it is on. */
export const MORNING = "desk.day.morning";
/** The shell storage key: the day it last opened by itself, and whether the person turned it off. */
export const DAY_KEY = "day-card";
/** From when, and until when, in local hours, it opens on a day it has opened before. */
export const FROM_HOUR = 5;
export const UNTIL_HOUR = 12;
/** How often it looks whether the moment came; a look reads nothing from the core. */
const TICK_MS = 2_000;
/**
 * How long the desk must have shown with no overlay before it opens: the first run and its welcome
 * back come up a moment after the start, and the card never opens under them.
 */
export const SETTLE_MS = 6_000;

/** What the shell keeps of it. */
export interface Kept {
  /** The day (`YYYY-MM-DD`, local) it last opened by itself. */
  opened?: string;
  /** The person turned the morning opening off. */
  off?: boolean;
}

type Ctx = Pick<ShellCtx, "store" | "wall" | "bridge" | "runtime" | "attention" | "tr" | "started">;

export interface MorningOptions {
  doc?: Document;
  /** Run `run` every `ms`; answers what stops it. Timers by default. */
  every?: (ms: number, run: () => void) => () => void;
}

const timers = (ms: number, run: () => void) => {
  const id = setInterval(run, ms);
  return () => clearInterval(id);
};

const keptOf = (value: unknown): Kept =>
  value && typeof value === "object" ? (value as Kept) : {};

/** Whether the card is due to open by itself at `now`, as far as the day and the hour go. */
export function dueAt(kept: Kept, now: number): boolean {
  if (kept.off === true || kept.opened === dayOf(now)) return false;
  if (kept.opened === undefined) return true;
  const hour = new Date(now).getHours();
  return hour >= FROM_HOUR && hour < UNTIL_HOUR;
}

/** Whether an overlay shows over the desk now: the first run, the palette, a view. */
const covered = (doc: Document | undefined): boolean =>
  doc?.querySelector(".desk-surface--overlay:not([hidden])") != null;

export function mountDayMorning(ctx: Ctx, options: MorningOptions = {}): () => void {
  const doc = options.doc ?? (typeof document === "undefined" ? undefined : document);
  let kept: Kept = {};
  let loaded = false;
  let opening = false;
  let locked = false;
  let mounted = true;
  /** Since when no overlay has covered the desk, as far as the looks saw. */
  let clearSince: number | undefined;

  const save = () => void ctx.bridge.storage.set(DAY_KEY, kept).catch(() => {});
  const installed = () =>
    ctx.runtime.apps?.listed?.().some((app) => app.id === DAY_APP && app.enabled) === true;
  const quiet = () => {
    const signals = signalsOf(ctx, locked);
    return !(
      signals.locked ||
      signals.sharing ||
      signals.meeting ||
      signals.presenting ||
      signals.busy ||
      signals.writing
    );
  };

  const consider = () => {
    if (!loaded || opening || !mounted || doc?.visibilityState === "hidden") return;
    const now = ctx.wall();
    if (covered(doc)) clearSince = undefined;
    else clearSince ??= now;
    if (clearSince === undefined || now - clearSince < SETTLE_MS) return;
    if (!dueAt(kept, now) || !installed() || awayNow(ctx) || !quiet()) return;
    opening = true;
    // Kept before it opens: a card that cannot open is not tried again all day.
    kept = { ...kept, opened: dayOf(now) };
    save();
    void ctx.runtime.commands
      .run("desk.apps.open", { app: DAY_APP })
      .catch(() => undefined)
      .finally(() => {
        opening = false;
      });
  };

  const switchIt = async (args: unknown) => {
    const on = (args as { on?: unknown } | undefined)?.on;
    if (typeof on === "boolean") {
      const { off: _off, ...rest } = kept;
      kept = on ? rest : { ...rest, off: true };
      save();
    }
    return { on: kept.off !== true };
  };

  const every = options.every ?? timers;
  const visible = () => consider();
  doc?.addEventListener("visibilitychange", visible);
  const offs: (() => void)[] = [
    ctx.runtime.commands.define(MORNING, {
      title: () => ctx.tr("dayMorning"),
      keywords: ["today", "morning", "오늘", "아침"],
      owner: "desk",
      run: switchIt,
    }),
    every(TICK_MS, consider),
    ctx.store.watch((s) => s.composer, consider),
    ctx.store.watch((s) => s.eris.state, consider),
    watchRoom(ctx, consider),
    ctx.bridge.screen?.locked((now) => {
      locked = now;
      consider();
    }) ?? (() => {}),
  ];

  // Looked at once the desk's start is done and its apps are mounted (or could not be).
  const ready = Promise.all([ctx.started, ctx.runtime.apps?.ready]).catch(() => undefined);
  void ready
    .then(() => ctx.bridge.storage.get<Kept>(DAY_KEY))
    .catch(() => undefined)
    .then((value) => {
      kept = { ...keptOf(value), ...kept };
      loaded = true;
      consider();
    });

  return () => {
    mounted = false;
    doc?.removeEventListener("visibilitychange", visible);
    for (const off of offs) off();
  };
}
