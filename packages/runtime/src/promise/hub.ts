/**
 * Where the desk's promises meet the rest of the shell (ADR 0650): the keeper, once the desk mounted
 * it, for the talk line and her spoken turns; the timers that run and the card of a promise told
 * while her voice was held, for her HUD. One hub per desk, by its store.
 */
import type { Keeper } from "./keeper";

/** A timer as her HUD counts it down. */
export interface HudTimer {
  id: string;
  /** Its name ("5분 타이머", "라면 타이머"). */
  label: string;
  /** When it ends (ms since the epoch). */
  at: number;
  /** Its length (ms). */
  length: number;
}

/** A promise told without her voice, shown on her HUD until `until`. */
export interface HudCard {
  line: string;
  until: number;
  /** It tells of something that is done, not of a promise that came due (ADR 0954). */
  done?: boolean;
}

/** How long a card stays on her HUD. */
export const CARD_MS = 30_000;

export class PromiseHub {
  keeper: Keeper | undefined;
  #timers: HudTimer[] = [];
  #card: HudCard | undefined;
  #theirs = false;
  readonly #listeners = new Set<() => void>();

  timers(): readonly HudTimer[] {
    return this.#timers;
  }

  card(now: number): HudCard | undefined {
    return this.#card && this.#card.until > now ? this.#card : undefined;
  }

  setTimers(timers: HudTimer[]): void {
    const same =
      timers.length === this.#timers.length &&
      timers.every((t, i) => {
        const was = this.#timers[i];
        return was?.id === t.id && was.at === t.at && was.label === t.label;
      });
    if (same) return;
    this.#timers = timers;
    this.#changed();
  }

  show(line: string, now: number, done = false): void {
    this.#card = { line, until: now + CARD_MS, ...(done ? { done } : {}) };
    this.#changed();
  }

  /** Whether what she did stopped at a press that is the person's own: their payment (ADR 0954). */
  get theirs(): boolean {
    return this.#theirs;
  }

  setTheirs(theirs: boolean): void {
    if (theirs === this.#theirs) return;
    this.#theirs = theirs;
    this.#changed();
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

const hubs = new WeakMap<object, PromiseHub>();

/** The promises of the desk whose store is `store`. */
export function hubFor(store: object): PromiseHub {
  let hub = hubs.get(store);
  if (!hub) {
    hub = new PromiseHub();
    hubs.set(store, hub);
  }
  return hub;
}
