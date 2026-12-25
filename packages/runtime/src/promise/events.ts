/**
 * What a promise that waits for something watches (ADR 0650). A meeting's end is the attention
 * state's meeting signal going off after the promise was made (ADR 0630); where that signal is
 * unknown, the end of the calendar event in progress, or of the next one within two hours. The
 * person's return is idle or away, or a locked screen, and then its end; a desk that just started
 * counts as one. A run's end: the runs going on when the promise was made (those whose title,
 * agent or project hold its words, if any) have all ended; with none going on, the next one that
 * ends. A file: a path created in the watched folder, whose name holds the words, if any.
 */
import type { AttentionState, RunItem } from "@endue-ai/bridge";
import type { Attention } from "../attention/state";
import type { Book } from "./book";
import type { Pledge } from "./types";

/** How often runs are looked at. */
export const RUNS_MS = 15_000;
/** How far ahead a calendar event counts as the meeting meant. */
const AHEAD_MS = 2 * 60 * 60_000;
const AWAY = ["idle", "away"];

export interface EventDeps {
  attention?: Pick<Attention, "now" | "watch">;
  /** Hears the screen lock and unlock. */
  locked?(listener: (locked: boolean) => void): () => void;
  /** The runs going on now and those updated since `since` (ms). */
  runs(since: number): Promise<RunItem[]>;
  /** The end of the calendar event in progress, or of the next one before `until`. */
  meetingEnd(now: number, until: number): Promise<number | undefined>;
  /** Watch a folder for new paths; answers what stops it, or undefined when not allowed. */
  watch(path: string, created: (path: string) => void): Promise<(() => void) | undefined>;
  every(ms: number, run: () => void): () => void;
  now(): number;
}

const going = (run: RunItem) => run.state === "running" || run.state === "waiting";
const holds = (run: RunItem, words?: string) => {
  if (!words) return true;
  const hay = `${run.title} ${run.agent} ${run.project ?? ""} ${run.command ?? ""}`.toLowerCase();
  return words
    .toLowerCase()
    .split(/\s+/u)
    .every((w) => hay.includes(w));
};
const away = (state: AttentionState) => state.active.some((s) => AWAY.includes(s));
const meetingKnown = (state: AttentionState | undefined) =>
  state !== undefined && !state.unknown.includes("meeting");

export class Watchers {
  readonly #book: Book;
  readonly #deps: EventDeps;
  /** Back promises whose person has left. */
  readonly #left = new Set<string>();
  readonly #files = new Map<string, () => void>();
  readonly #asked = new Set<string>();
  #locked = false;
  readonly #offs: (() => void)[] = [];

  constructor(book: Book, deps: EventDeps) {
    this.#book = book;
    this.#deps = deps;
    // A desk that just started counts as a return.
    for (const p of this.#of("back")) this.#left.add(p.id);
    const { attention } = deps;
    if (attention) this.#offs.push(attention.watch((state, was) => this.#room(state, was)));
    if (deps.locked)
      this.#offs.push(
        deps.locked((now) => {
          this.#locked = now;
          if (now) for (const p of this.#of("back")) this.#left.add(p.id);
          else this.#present();
        }),
      );
    this.#offs.push(deps.every(RUNS_MS, () => void this.#runs().catch(() => {})));
    queueMicrotask(() => this.#present());
  }

  /** The book changed: watch what new promises wait for, stop watching what went. */
  sync(): void {
    const ids = new Set(this.#book.waiting().map((p) => p.id));
    for (const [id, stop] of this.#files)
      if (!ids.has(id)) {
        stop();
        this.#files.delete(id);
      }
    for (const id of this.#left) if (!ids.has(id)) this.#left.delete(id);
    for (const p of this.#of("file")) void this.#watchFile(p);
    for (const p of this.#of("meeting-end")) void this.#calendar(p);
    // What a new run-end promise waits for is noted at once, not at the next look.
    if (this.#of("run-end").some((p) => !p.runs)) void this.#runs().catch(() => {});
  }

  dispose(): void {
    for (const off of this.#offs.splice(0)) off();
    for (const stop of this.#files.values()) stop();
    this.#files.clear();
  }

  #of(on: Pledge["on"]): Pledge[] {
    return this.#book.waiting().filter((p) => p.on === on && p.at === undefined);
  }

  #fire(p: Pledge): void {
    this.#left.delete(p.id);
    this.#book.fire(p.id, this.#deps.now());
  }

  #room(state: AttentionState, was: AttentionState): void {
    if (was.active.includes("meeting") && !state.active.includes("meeting"))
      for (const p of this.#of("meeting-end")) this.#fire(p);
    if (away(state)) for (const p of this.#of("back")) this.#left.add(p.id);
    else this.#present();
  }

  /** The person is here: back promises whose person had left are due. */
  #present(): void {
    const state = this.#deps.attention?.now();
    if (this.#locked || (state && away(state))) return;
    for (const p of this.#of("back")) if (this.#left.has(p.id)) this.#fire(p);
  }

  /** Where the attention state cannot tell a meeting, the calendar's end is the time. */
  async #calendar(p: Pledge): Promise<void> {
    if (meetingKnown(this.#deps.attention?.now()) || this.#asked.has(p.id)) return;
    this.#asked.add(p.id);
    const now = this.#deps.now();
    const end = await this.#deps.meetingEnd(now, now + AHEAD_MS).catch(() => undefined);
    if (end !== undefined && this.#book.get(p.id)?.state === "waiting") this.#book.fire(p.id, end);
  }

  async #runs(): Promise<void> {
    const waiting = this.#of("run-end");
    if (waiting.length === 0) return;
    const since = Math.min(...waiting.map((p) => p.made));
    const runs = await this.#deps.runs(since);
    for (const p of waiting) {
      if (!p.runs) {
        // What was going on when it was made, by its words.
        const ids = runs.filter((r) => going(r) && holds(r, p.match)).map((r) => r.id);
        this.#book.note(p.id, { runs: ids });
        continue;
      }
      const ended = p.runs.length
        ? p.runs.every((id) => !runs.some((r) => r.id === id && going(r)))
        : runs.some((r) => !going(r) && holds(r, p.match) && Date.parse(r.endedAt ?? "") > p.made);
      if (ended) this.#fire(p);
    }
  }

  async #watchFile(p: Pledge): Promise<void> {
    if (!p.path || this.#files.has(p.id) || this.#asked.has(p.id)) return;
    this.#asked.add(p.id);
    const words = p.match?.toLowerCase();
    const stop = await this.#deps.watch(p.path, (path) => {
      const name = path.split(/[\\/]/u).pop()?.toLowerCase() ?? "";
      if (!words || name.includes(words)) {
        const live = this.#book.get(p.id);
        if (live?.state === "waiting") this.#fire(live);
      }
    });
    if (!stop) return;
    if (this.#book.get(p.id)?.state !== "waiting") stop();
    else this.#files.set(p.id, stop);
  }
}
