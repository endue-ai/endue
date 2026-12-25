/**
 * What two Erises say to each other, where the person sees it (ADR 0963): the newest two lines on
 * her island, or at her seat while the desk has the focus, each long enough to read, and all of it
 * in the task panel with what was told and what never is.
 */
import type { FriendMeetWhat } from "@endue-ai/bridge";
import { ENDED_MS, type FarView, farFor } from "../eris/far";
import type { ShellCtx } from "../shell/context";
import { friendsText } from "./copy";

/** A line is read before the next one comes, or before a question takes its place. */
export const LINE_MS = 2500;
/** They stay this long while nothing more is said. */
export const STAY_MS = 60_000;

/** An exchange as a task of hers keeps it, for the panel. */
export interface Passed {
  /** The friend, and what the two would meet for. */
  name: string;
  what: FriendMeetWhat;
  lines: { text: string; mine?: true }[];
}

type Ctx = Pick<ShellCtx, "store" | "ticker">;

export class Shown {
  readonly #ctx: Ctx;
  readonly #state: string;
  readonly #task: number | undefined;
  #passed: Passed;
  #view: FarView | undefined;
  #read: Promise<void> = Promise.resolve();

  /** With `name`'s Eris; `state` is the strip's words, `task` the key of the task it is part of. */
  constructor(ctx: Ctx, about: Omit<Passed, "lines">, state: string, task?: number) {
    this.#ctx = ctx;
    this.#state = state;
    this.#task = task;
    this.#passed = { ...about, lines: [] };
    this.#show();
  }

  /** The next line, once the one before was read. */
  async say(text: string, mine = false): Promise<void> {
    await this.#read;
    const line = { text, ...(mine ? { mine: true as const } : {}) };
    this.#passed = { ...this.#passed, lines: [...this.#passed.lines, line] };
    const { store, ticker } = this.#ctx;
    if (this.#task !== undefined)
      store.set((s) => ({
        erisTasks: s.erisTasks.map((t) =>
          t.key === this.#task ? { ...t, passed: this.#passed } : t,
        ),
      }));
    this.#show();
    this.#read = new Promise((resolve) => void ticker.after(LINE_MS, resolve));
  }

  /** Resolves once the last line was read. */
  read(): Promise<void> {
    return this.#read;
  }

  /** The two lines again, once the question that took their place was answered. */
  again(): void {
    this.#show();
  }

  /** A question takes its place, or nothing does. */
  end(): void {
    const far = farFor(this.#ctx.store);
    if (this.#view && far.view() === this.#view) far.clear();
    this.#view = undefined;
  }

  /** What came of it, for a moment. */
  done(line: string, problem = false): void {
    this.#view = { ring: problem ? "problem" : "done", line, desk: true };
    farFor(this.#ctx.store).show(this.#view, ENDED_MS, this.#ctx.ticker);
  }

  #show(): void {
    const { store, ticker } = this.#ctx;
    const { lang } = store.get();
    const theirs = friendsText(lang, "who.theirs", { name: this.#passed.name });
    const lines = this.#passed.lines.slice(-2).map(({ text, mine }) => ({
      text,
      ...(mine ? { mine } : {}),
      who: mine ? friendsText(lang, "who.mine") : theirs,
    }));
    this.#view = {
      ring: "working",
      state: this.#state,
      line: "",
      desk: true,
      ...(lines.length > 0 ? { subtitles: { app: theirs, lines } } : {}),
    };
    farFor(store).show(this.#view, STAY_MS, ticker);
  }
}
