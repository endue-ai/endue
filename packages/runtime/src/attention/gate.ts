/**
 * When Eris speaks first (ADR 0630). A line offered to the gate is said at once while her voice is
 * free; while the person is in a meeting, shares or presents the screen, speaks, types in a burst or
 * has do-not-disturb on, it is held, and an urgent one shows without a sound (unless her HUD is
 * hidden for a shared screen). What was held is said when her voice is free again: at the next
 * pause, as it was; after a meeting, sharing, presenting or focus, more than one becomes one line.
 * A held line whose subject no longer stands (`stands()` false) is dropped. Lane P's speak-up
 * sends her lines here; this module decides only when.
 */
import type { AttentionSignal, AttentionState, Language } from "@endue-ai/bridge";
import { attentionText } from "./copy";
import { type Attention, LONG } from "./state";

/** A line she would say first. */
export interface Line {
  line: string;
  /** What it is about, in a few words, for the one line after a meeting. */
  short?: string;
  /** Shown silently while her voice is held. */
  urgent?: boolean;
  /** Whether it still matters when it comes to be said; true when absent. */
  stands?: () => boolean;
}

export type Verdict = "say" | "show" | "hold";

/** What the gate does with a line now. */
export function verdictOf(state: AttentionState, urgent = false): Verdict {
  if (state.voice) return "say";
  if (urgent && state.hud) return "show";
  return "hold";
}

/** Where the gate's lines go. */
export interface GateOut {
  /** Say a line aloud (and show it as she does). */
  say(line: string): void;
  /** Show a line without a sound. */
  show(line: string): void;
}

export class Gate {
  readonly #held: Line[] = [];
  /** The long signals that held her voice while lines waited. */
  readonly #through = new Set<AttentionSignal>();
  readonly #off: () => void;

  constructor(
    private readonly attention: Attention,
    private readonly out: GateOut,
    private readonly lang: () => Language,
  ) {
    this.#off = attention.watch((state) => this.#changed(state));
  }

  /** Offer a line: said, shown silently, or held until her voice is free. */
  offer(line: Line): Verdict {
    const state = this.attention.now();
    const verdict = verdictOf(state, line.urgent);
    if (verdict === "say") this.out.say(line.line);
    else {
      if (verdict === "show") this.out.show(line.line);
      this.#held.push(line);
      this.#note(state);
    }
    return verdict;
  }

  /** The lines held now. */
  held(): readonly Line[] {
    return this.#held;
  }

  dispose(): void {
    this.#off();
  }

  #note(state: AttentionState) {
    for (const signal of state.active) if (LONG.includes(signal)) this.#through.add(signal);
  }

  #changed(state: AttentionState) {
    if (!state.voice) {
      if (this.#held.length > 0) this.#note(state);
      return;
    }
    const lines = this.#held.splice(0).filter((l) => l.stands?.() ?? true);
    const through = [...this.#through];
    this.#through.clear();
    if (lines.length === 0) return;
    if (lines.length === 1 || through.length === 0) {
      this.out.say(lines.map((l) => l.line).join(" "));
      return;
    }
    const lang = this.lang();
    const list = lines.map((l) => l.short ?? l.line).join(", ");
    const after = through.includes("meeting") ? "after.meeting" : "after.away";
    this.out.say(attentionText(lang, after, { count: lines.length, list }));
  }
}
