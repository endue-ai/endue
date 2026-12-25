/** What Eris's HUD over other apps shows (ADR 0604), as `hud.ts` makes it and its page draws it. */
import type { EarState } from "./ear-state";
import type { HudSubtitles } from "./hud-subtitles";
import type { IslandSide } from "./island";
import type { IslandWork } from "./island-work";
import type { HandsFreeHeard } from "./talk-types";

export type HudMark = NonNullable<HandsFreeHeard["mark"]>;

export type HudRing =
  | "listening"
  | "thinking"
  | "speaking"
  | HudMark
  | "timer"
  | "due"
  | "marks"
  | "rest"
  | "subtitles";

/** The ring of a turn that ended: done, unless something of it still waits for the person. */
export function endedRing(mark: HudMark | undefined, asks: boolean, theirs = false): HudRing {
  const ended = mark ?? (asks ? "asking" : "done");
  return ended === "done" && theirs ? "asking" : ended;
}

/** A timer the page counts down: its name, when it ends and its length (ms). */
export interface HudTimerView {
  label: string;
  at: number;
  length: number;
}

/**
 * What the HUD shows: `follow` is the follow-up window's milliseconds as it opened, 0 for none;
 * `timers`, when any run; `progress`, how far along her task is while she thinks, with its
 * percentage when known; `marks`, how many of her teaching marks stay; `behind`, while she works
 * in an app behind the person's, its line and a picture of its window; `rest`, the island at rest
 * (ADR 0832), with `line` its sentence and `detail` what goes after it; `side`, its dots and her
 * colours (ADR 0846); `work`, what goes on now with how much `more`, and `ear`, whether Listening
 * hears, at rest and through her turn; `typed`, her answer to a line typed on the island, whole;
 * `answers`, the buttons that answer her question in front (ADR 0920); `state`, what the strip says
 * in place of the ring's word, `facts`, what the question is about as names and values, and
 * `countdown`, what goes ahead when its time runs out (ADR 0951); `theirs`, that what waits is a
 * press of the person's own and not a number to say (ADR 0954).
 */
export interface HudView {
  ring: HudRing;
  heard: string;
  line: string;
  follow: number;
  choices: string[];
  lang: string;
  progress?: { text: string; percent?: number };
  behind?: { text: string; picture?: string };
  timers?: HudTimerView[];
  marks?: number;
  subtitles?: HudSubtitles;
  rest?: true;
  detail?: string;
  side?: IslandSide;
  work?: IslandWork[];
  more?: number;
  ear?: EarState;
  typed?: true;
  answers?: HudAnswers;
  state?: string;
  facts?: HudFact[];
  countdown?: HudCountdown;
  theirs?: true;
}

/** Her question in front, answered by a press: its id, and the yes and no buttons' words; a send
 * that counts down has only the one that stops it (ADR 0951). `code` is the number to say, for a
 * question that takes one: no other number in its line is. */
export interface HudAnswers {
  id: string;
  yes?: string;
  no: string;
  code?: number;
}

/** One thing a question is about: its name on the left, its value on the right; with `open` a press
 * on the value opens the desk, where the rest of it is (ADR 0966). */
export interface HudFact {
  label: string;
  value?: string;
  open?: true;
}

/** What goes ahead at `at` (the wall's clock, ms) unless it is stopped, `length` ms from its start. */
export interface HudCountdown {
  at: number;
  length: number;
}
