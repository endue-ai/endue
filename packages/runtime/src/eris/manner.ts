/**
 * When Eris speaks first (ADR 0502), as the active profile's `eris.manner` says. `interrupt`:
 * `none`, she never does (results wait in the notice centre); `attention-only`, only of what waits
 * on the person (a held call, a run that needs input, a routine that failed); `all`, of results that
 * are ready too. Do-not-disturb holds every line whose level the person did not let through
 * (`desk.notify.dnd-allows`): what waits is a warning, a result is info. The greeting is due once
 * a day, at the first show of a local calendar day. Answers in text only (`desk.eris.answers`,
 * ADR 0788) keep `voice` off for every line, whatever the profile says.
 */
import type { NotifyLevel } from "@endue-ai/bridge";
import type { Mode, ModeEris } from "../modes/types";

export type Manner = ModeEris["manner"];
/** What she may speak of: what waits on the person (`held`, `input`, `failed`), or a result. */
export type NewsKind = "held" | "input" | "failed" | "ready";
/** Do-not-disturb, and the levels that still come through it. */
export interface Dnd {
  on: boolean;
  allows: readonly NotifyLevel[];
}

/** A desk without a profile's word: she speaks of what waits, silently, and greets with nothing. */
export const MANNER: Manner = { interrupt: "attention-only", voice: false, greeting: "" };

/** The profile in force: the one the desk shows, else the first. */
export const activeMode = (s: { modes: Mode[]; modeId: string }): Mode | undefined =>
  s.modes.find((m) => m.manifest.id === s.modeId) ?? s.modes[0];

/** The manner in force; answers in text only (ADR 0788) keep her voice off whatever it says. */
export const mannerOf = (s: { modes: Mode[]; modeId: string; answersInText?: boolean }): Manner => {
  const manner = activeMode(s)?.eris.manner ?? MANNER;
  return s.answersInText === true && manner.voice ? { ...manner, voice: false } : manner;
};

/** What waits on the person shows as a warning; a result that is ready, as info. */
export const levelOf = (kind: NewsKind): NotifyLevel => (kind === "ready" ? "info" : "warning");

/** Whether she says a line of this kind now, holds it until do-not-disturb ends, or keeps quiet. */
export function speakFirst(kind: NewsKind, manner: Manner, dnd: Dnd): "say" | "hold" | "quiet" {
  if (manner.interrupt === "none") return "quiet";
  if (kind === "ready" && manner.interrupt !== "all") return "quiet";
  return dnd.on && !dnd.allows.includes(levelOf(kind)) ? "hold" : "say";
}

/** A local calendar day, as YYYY-MM-DD. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Whether the greeting is due at `now`, given the day it was last given. */
export const greetingDue = (manner: Manner, last: string | undefined, now: number): boolean =>
  manner.greeting.trim() !== "" && last !== dayOf(now);
