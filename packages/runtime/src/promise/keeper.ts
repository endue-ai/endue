/**
 * The keeper of Eris's promises (ADR 0650): what the talk line, her spoken turns, her tools and
 * Settings ask of the book, answered in one line of hers. "That" is the promise last made or told;
 * a bare "취소해" means it only while it is fresh (two minutes), else the line goes on to her.
 */
import type { Language } from "@endue-ai/bridge";
import { type Book, PledgeError } from "./book";
import { dueText, labelOf, lengthText, promiseText, takenLine, whenText } from "./copy";
import { type Pledge, type PledgeInput, TOLD_MS } from "./types";
import type { DayTimes } from "./when";
import { type Said, saidOf } from "./words";

/** How long "취소해" alone means the promise just made or told. */
export const FRESH_MS = 2 * 60_000;

export interface KeeperDeps {
  book: Book;
  now(): number;
  lang(): Language;
  times(): DayTimes;
  /** Save to the OS Reminders too; whether it was saved. */
  todo(title: string, at?: number): Promise<boolean>;
}

export type Made = { pledge: Pledge; line: string } | { refused: PledgeError["why"]; line: string };

const touched = (p: Pledge) => Math.max(p.made, p.told ?? 0);

export class Keeper {
  readonly book: Book;
  readonly #deps: KeeperDeps;

  constructor(deps: KeeperDeps) {
    this.book = deps.book;
    this.#deps = deps;
  }

  /** Make a promise; what she says back, or why it was refused. */
  add(input: PledgeInput, relative = false): Made {
    const now = this.#deps.now();
    try {
      const pledge = this.book.add(input, now);
      return { pledge, line: takenLine(pledge, now, relative) };
    } catch (error) {
      if (!(error instanceof PledgeError)) throw error;
      return { refused: error.why, line: promiseText(input.lang, `refused.${error.why}`) };
    }
  }

  /** Answer a line about promises; undefined, at once, when it is not one. */
  answer(text: string): Promise<string> | undefined {
    const said = saidOf(text, this.#deps.now(), this.#deps.times());
    const back = said ? this.#take(said, text) : undefined;
    return back === undefined ? undefined : Promise.resolve(back);
  }

  /** The time left on the nearest timer, else the nearest promise with a time. */
  left(named = true): string | undefined {
    const lang = this.#deps.lang();
    const now = this.#deps.now();
    const timed = this.book.waiting().filter((p) => p.at !== undefined);
    const next = this.book.timers()[0] ?? timed[0];
    if (!next || next.at === undefined) {
      const event = this.book.waiting()[0];
      if (event) return promiseText(lang, "left.event", { label: labelOf(event, now) });
      return named ? promiseText(lang, "left.none") : undefined;
    }
    const left = lengthText(lang, next.at - now, next.at - now < 10 * 60_000);
    return promiseText(lang, "left.one", { label: labelOf(next, now), left });
  }

  /** Cancel one: by id, the newest of a kind, or "that". */
  cancel(which: { id?: string; kind?: Pledge["kind"] } = {}): string {
    const lang = this.#deps.lang();
    const now = this.#deps.now();
    const target = which.id
      ? this.book.get(which.id)
      : which.kind === "timer"
        ? (this.book.timers()[0] ?? this.book.latest(now, "timer"))
        : this.book.latest(now, which.kind);
    if (!target) return promiseText(lang, "cancel.none");
    this.book.cancel(target.id);
    return promiseText(lang, "cancel.done", { label: labelOf(target, now) });
  }

  /** Put one off by `ms`: by id, or "that". */
  postpone(ms: number, id?: string): { pledge?: Pledge; line: string } {
    const lang = this.#deps.lang();
    const now = this.#deps.now();
    const target = id ? this.book.get(id) : this.book.latest(now);
    if (!target) return { line: promiseText(lang, "postpone.none") };
    const moved = this.book.postpone(target.id, ms, now);
    if (!moved || moved.at === undefined) return { line: promiseText(lang, "postpone.event") };
    const when = whenText(lang, moved.at, now);
    const length = lengthText(lang, ms, false);
    return { pledge: moved, line: promiseText(lang, "postpone.done", { length, when }) };
  }

  /** Every promise that waits, in one line. */
  list(): string {
    const lang = this.#deps.lang();
    const now = this.#deps.now();
    const waiting = this.book.waiting();
    if (waiting.length === 0) return promiseText(lang, "list.none");
    const sep = promiseText(lang, "list.sep");
    const list = waiting.map((p) => `${labelOf(p, now)} (${dueText(p, now)})`).join(sep);
    return promiseText(lang, "list.some", { count: waiting.length, list });
  }

  /** Save a promise to the OS Reminders too; what she says about it. */
  async todo(pledge: Pledge): Promise<string> {
    const title = pledge.about || labelOf(pledge, this.#deps.now());
    const saved = await this.#deps.todo(title, pledge.at).catch(() => false);
    return promiseText(pledge.lang, saved ? "todo.done" : "todo.failed");
  }

  /** What she says back, or undefined when the line is not hers to answer after all. */
  #take(said: Said, text: string): string | Promise<string> | undefined {
    const now = this.#deps.now();
    const lang = this.#deps.lang();
    const latest = this.book.latest(now);
    switch (said.ask) {
      case "left":
        return this.left(/타이머|timer/iu.test(text));
      case "cancel":
        if (said.bare && (!latest || now - touched(latest) > FRESH_MS)) return undefined;
        return this.cancel({ kind: said.kind });
      case "postpone":
        return latest ? this.postpone(said.ms).line : undefined;
      case "list":
        return this.list();
      case "todo":
        return latest ? this.todo(latest) : promiseText(lang, "todo.none");
      case "remind":
        if (
          said.again &&
          !said.about &&
          latest?.state === "told" &&
          now - (latest.told ?? 0) < TOLD_MS
        )
          return this.postpone(said.at - now).line;
        return this.#made(
          { kind: "reminder", about: said.about, lang, at: said.at, todo: said.todo },
          said.relative,
        );
      case "timer":
        return this.#made(
          {
            kind: "timer",
            about: said.about,
            lang,
            at: now + said.ms,
            length: said.ms,
            todo: said.todo,
          },
          true,
        );
      case "on":
        return this.#made({
          kind: "reminder",
          about: said.about,
          lang,
          on: said.on,
          todo: said.todo,
          ...(said.match ? { match: said.match } : {}),
        });
    }
  }

  async #made(input: PledgeInput, relative = false): Promise<string> {
    const made = this.add(input, relative);
    if (!("pledge" in made) || !input.todo) return made.line;
    return `${made.line} ${await this.todo(made.pledge)}`;
  }
}
