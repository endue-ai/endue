/**
 * Reading the room on the runtime's side (ADR 0630): the attention state the core tells
 * (`attention.get`, then each `attention.changed`), kept for the shell. Whoever decides whether
 * Eris speaks, shows or waits reads it here: `now()`, `holds(signal)` and `watch(listener)`.
 * Whoever has her speak first tells it (`spoke`), so the person's "not now" or "why now?" can name
 * that moment (ADR 0632); `note`, `notes` and `forget` reach the core's timing notes.
 */
import type {
  AttentionNote,
  AttentionSignal,
  AttentionState,
  BridgeClient,
} from "@endue-ai/bridge";

/** Before the core answers, and on a desk without one: nothing holds, she may speak and show. */
export const OPEN: AttentionState = {
  active: [],
  unknown: [],
  voice: true,
  hud: true,
  listen: true,
  since: "",
};

/** The signals that end in one line of what was held, rather than at the next pause. */
export const LONG: readonly AttentionSignal[] = [
  "meeting",
  "sharing",
  "presenting",
  "focus",
  "away",
];

/**
 * The one rule for every surface she draws over other apps (ADR 0632): her HUD, her marks, answer
 * cards and progress lines show only while this holds. False while the screen is shared or
 * recorded, unless the person chose to keep them (`desk.eris.attention.while-sharing`).
 */
export const showsOverApps = (state: AttentionState): boolean => state.hud;

/** A line she said first, when, and the state she said it in. */
export interface Spoken {
  line: string;
  /** Wall-clock ms. */
  at: number;
  state: AttentionState;
}

/** The longest line a timing note keeps. */
const MAX_LINE = 500;

const same = (a: AttentionState, b: AttentionState) =>
  a.voice === b.voice &&
  a.hud === b.hud &&
  a.listen === b.listen &&
  a.app === b.app &&
  a.output === b.output &&
  a.active.join() === b.active.join() &&
  a.unknown.join() === b.unknown.join();

/** The attention state now, and who listens to its changes. */
export class Attention {
  #state: AttentionState = OPEN;
  readonly #listeners = new Set<(state: AttentionState, was: AttentionState) => void>();
  #spoken: Spoken | undefined;
  #core: Pick<BridgeClient, "call"> | undefined;

  now(): AttentionState {
    return this.#state;
  }

  holds(signal: AttentionSignal): boolean {
    return this.#state.active.includes(signal);
  }

  /** Called with the new state and the one before, at each change. */
  watch(listener: (state: AttentionState, was: AttentionState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** She said `line` first, at `at` (wall-clock ms). */
  spoke(line: string, at = Date.now()): void {
    this.#spoken = { line, at, state: this.#state };
  }

  /** The last line she said first, until a note is kept about it. */
  lastSpoken(): Spoken | undefined {
    return this.#spoken;
  }

  /** The core that keeps the timing notes; `followAttention` hands it over. */
  reach(core: Pick<BridgeClient, "call">): void {
    this.#core = core;
  }

  /** Keep a timing note: she should not have spoken first at `saidAt` (wall-clock ms). */
  async note(saidAt: number, line?: string): Promise<AttentionNote> {
    if (!this.#core) throw new Error("no core keeps timing notes here");
    if (this.#spoken?.at === saidAt) this.#spoken = undefined;
    const params = {
      saidAt: new Date(saidAt).toISOString(),
      ...(line ? { line: line.slice(0, MAX_LINE) } : {}),
    };
    return (await this.#core.call("attention.note", params)).note;
  }

  /** The timing notes, newest first; none where no core keeps them. */
  async notes(): Promise<AttentionNote[]> {
    return this.#core ? (await this.#core.call("attention.notes", {})).notes : [];
  }

  /** Forget every timing note; how many went. */
  async forget(): Promise<number> {
    return this.#core ? (await this.#core.call("attention.forget", {})).forgotten : 0;
  }

  /** Take the core's state; listeners hear it only when something changed. */
  take(state: AttentionState): void {
    const was = this.#state;
    if (same(was, state)) {
      this.#state = state;
      return;
    }
    this.#state = state;
    for (const listener of [...this.#listeners]) listener(state, was);
  }
}

/** Keep `attention` as the core tells it: one attention.get, then every attention.changed. */
export function followAttention(
  attention: Pick<Attention, "take"> & Partial<Pick<Attention, "reach">>,
  core: Pick<BridgeClient, "call" | "onEvent">,
): () => void {
  attention.reach?.(core);
  let gone = false;
  let told = false;
  const off = core.onEvent((event) => {
    if (event.event !== "attention.changed") return;
    told = true;
    attention.take(event.data.state);
  });
  void core.call("attention.get", {}).then(
    ({ state }) => {
      // A change that came first is newer than the answer.
      if (!gone && !told) attention.take(state);
    },
    () => {},
  );
  return () => {
    gone = true;
    off();
  };
}
