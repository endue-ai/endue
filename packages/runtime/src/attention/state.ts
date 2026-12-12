/**
 * Reading the room on the runtime's side (ADR 0630): the attention state the core tells
 * (`attention.get`, then each `attention.changed`), kept for the shell. Whoever decides whether
 * Eris speaks, shows or waits reads it here: `now()`, `holds(signal)` and `watch(listener)`.
 */
import type { AttentionSignal, AttentionState, BridgeClient } from "@endue-ai/bridge";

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

const same = (a: AttentionState, b: AttentionState) =>
  a.voice === b.voice &&
  a.hud === b.hud &&
  a.listen === b.listen &&
  a.app === b.app &&
  a.active.join() === b.active.join() &&
  a.unknown.join() === b.unknown.join();

/** The attention state now, and who listens to its changes. */
export class Attention {
  #state: AttentionState = OPEN;
  readonly #listeners = new Set<(state: AttentionState, was: AttentionState) => void>();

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
  attention: Pick<Attention, "take">,
  core: Pick<BridgeClient, "call" | "onEvent">,
): () => void {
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
