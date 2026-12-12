/**
 * When Eris says an item of her feed (ADR 0625): tact over coverage. The profile's manner decides
 * what she may speak of first (ADR 0502); the moment decides whether now is the time. She waits
 * while she listens or thinks, while the person writes to her, while the screen is locked, and while
 * do-not-disturb holds the item's level. Until the attention state of JV-11 (#1281) feeds the rest,
 * `meeting`, `sharing` and `presenting` stay false: then she holds everything while the screen is
 * shared, and in a meeting or a presentation only shows what is urgent, without her voice.
 */
import type { NotifyLevel } from "@endue-ai/bridge";
import type { Dnd, Manner } from "../eris/manner";
import type { Importance } from "./types";

/** What the desk knows of the person's moment. */
export interface Signals {
  dnd: Dnd;
  /** The screen is locked. */
  locked: boolean;
  /** She listens or thinks. */
  busy: boolean;
  /** The person is writing to her in the talk line. */
  writing: boolean;
  /** In a meeting (a meeting app in front, or another app using the camera or microphone). */
  meeting?: boolean;
  /** The screen is shared or recorded. */
  sharing?: boolean;
  /** A presentation or a full-screen app is in front. */
  presenting?: boolean;
}

/**
 * `say`: now, aloud as her manner says; `show`: on her card, silently; `hold`: at the next moment
 * that allows it; `quiet`: not first at all (it stays on the feed, for when she is asked).
 */
export type Moment = "say" | "show" | "hold" | "quiet";

/** What is urgent counts as an error for do-not-disturb, high as a warning, normal as news. */
export const LEVEL: Record<Importance, NotifyLevel> = {
  urgent: "error",
  high: "warning",
  normal: "info",
};

/** The moment for an item of `importance` under `manner`, given what the desk knows. */
export function momentFor(importance: Importance, manner: Manner, signals: Signals): Moment {
  if (manner.interrupt === "none") return "quiet";
  if (importance === "normal" && manner.interrupt !== "all") return "quiet";
  if (signals.locked || signals.sharing) return "hold";
  if (signals.meeting || signals.presenting) return importance === "urgent" ? "show" : "hold";
  if (signals.busy || signals.writing) return "hold";
  if (signals.dnd.on && !signals.dnd.allows.includes(LEVEL[importance])) return "hold";
  return "say";
}
