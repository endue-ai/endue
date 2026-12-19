/**
 * The rules live subtitles keep with the room (ADR 0832, ADR 0630). They are for the person only:
 * nothing of them shows while the screen is shared, whatever `desk.eris.attention.while-sharing`
 * lets her HUD do, and what was said meanwhile does not show afterwards, only what comes next. And
 * while they run she answers aloud only into headphones: on speakers the call would hear her, so
 * her answers stay text (`answersInText`, as ADR 0788's choice does), until they end.
 */
import type { AttentionState } from "@endue-ai/bridge";

/** Whether subtitles may show now: never while the screen is shared. */
export const subtitlesShow = (state: AttentionState): boolean => !state.active.includes("sharing");

/** Whether her answers may be aloud while subtitles run: only into headphones. */
export const aloudWhileSubtitles = (state: AttentionState): boolean =>
  state.output === "headphones";

/**
 * What of the lines may show as the room changes: none while hidden, and afterwards only the
 * lines newer than the newest heard while hidden.
 */
export class Shown {
  #hidden = false;
  /** Lines up to this number were heard while hidden; -1 before any. */
  #upTo = -1;

  /** The room changed: `show` is `subtitlesShow`; `newest` the newest line heard so far. */
  room(show: boolean, newest: number): void {
    if (!show) this.#upTo = Math.max(this.#upTo, newest);
    this.#hidden = !show;
  }

  /** A line came while hidden: it never shows. */
  heard(n: number): void {
    if (this.#hidden) this.#upTo = Math.max(this.#upTo, n);
  }

  hidden(): boolean {
    return this.#hidden;
  }

  /** The newest line that may not show: lines after it may. */
  after(): number {
    return this.#upTo;
  }
}

/** The desk's store as the quiet rule reads and writes it. */
export interface AnswersStore {
  get(): { answersInText?: boolean };
  set(patch: { answersInText: boolean }): void;
}

/**
 * Keep her answers text while subtitles run and the sound does not go into headphones; `chosen`
 * is the person's own choice (`desk.eris.answers` at `text`), which stays in force throughout and
 * is put back when they end. Answers what ends it.
 */
export function quietAnswers(
  store: AnswersStore,
  room: { now(): AttentionState; watch(listener: (state: AttentionState) => void): () => void },
  chosen: () => boolean,
): () => void {
  const apply = (state: AttentionState) => {
    const text = chosen() || !aloudWhileSubtitles(state);
    if ((store.get().answersInText === true) !== text) store.set({ answersInText: text });
  };
  apply(room.now());
  const off = room.watch(apply);
  return () => {
    off();
    const text = chosen();
    if ((store.get().answersInText === true) !== text) store.set({ answersInText: text });
  };
}
