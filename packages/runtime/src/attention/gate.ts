/**
 * When Eris speaks first (ADR 0630). A line offered to the gate is said at once while her voice is
 * free; while the person is in a meeting, shares or presents the screen, speaks, types in a burst,
 * has do-not-disturb on or is away, it is held, and an urgent one shows without a sound (unless her
 * HUD is hidden for a shared screen). What was held is said when her voice is free again: at the
 * next pause, as it was; after a meeting, sharing, presenting or focus, more than one becomes one
 * line. Back from away (ADR 0631), more than one becomes one short line ("그동안 세 가지가
 * 있었어요.") and their list shows on her HUD (`brief`). A held line whose subject no longer stands
 * (`stands()` false) is dropped. The parts that speak first send their lines here (`gateFor`);
 * this module decides only when, and tells the attention what she said (`spoke`, ADR 0632).
 */
import type { AttentionSignal, AttentionState, Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { attentionText, thingsText } from "./copy";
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
  /** Show a line on her HUD for a while, as the list of what came up while the person was away. */
  brief?(line: string): void;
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
    if (verdict === "say") this.#say(line.line);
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

  #say(text: string) {
    this.out.say(text);
    this.attention.spoke(text);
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
      this.#say(lines.map((l) => l.line).join(" "));
      return;
    }
    const lang = this.lang();
    const list = lines.map((l) => l.short ?? l.line).join(", ");
    const things = thingsText(lang, lines.length);
    if (through.includes("away") && !through.includes("meeting")) {
      this.#say(attentionText(lang, "back", { things }));
      this.out.brief?.(attentionText(lang, "back.list", { list }));
      return;
    }
    const after = through.includes("meeting") ? "after.meeting" : "after.busy";
    this.#say(attentionText(lang, after, { things, list }));
  }
}

/**
 * The gate for a part of the desk that speaks first: its lines said by `say`, an urgent one shown
 * on her HUD without a sound, and the list after the person was away shown there too. Undefined on
 * a desk that does not read the room.
 */
export function gateFor(
  ctx: Pick<ShellCtx, "attention" | "brief" | "store">,
  say: (line: string) => void,
): Gate | undefined {
  if (!ctx.attention) return undefined;
  const brief = (line: string) => ctx.brief?.(line);
  return new Gate(ctx.attention, { say, show: brief, brief }, () => ctx.store.get().lang);
}
