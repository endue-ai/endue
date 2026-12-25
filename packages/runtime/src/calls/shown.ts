/**
 * A call she makes, where the person sees it (ADR 0966): on her island, or at her seat while the
 * desk has the focus, the strip says whom she calls and how long they talk, with the newest two
 * lines under it; a question to the person takes the lines' place while the clock goes on. At the
 * end stands what came of it, with a press that opens all of the call in words, which her task keeps
 * for the panel.
 */
import { type FarView, farFor } from "../eris/far";
import type { HudFact } from "../eris/hud-view";
import type { ShellCtx } from "../shell/context";
import { callsText } from "./copy";
import type { Errand } from "./errand";
import type { Line } from "./moves";
import { clockSaid, lengthSaid, whoParams } from "./said";

/** What she looks for shows this long while nothing comes of it. */
export const FINDING_MS = 45_000;
/** What came of a call stays this long: it takes a press. */
export const DONE_MS = 8000;
/** It shows this long after its last change; each second is one. */
const STAY_MS = 120_000;

/** A call as the task it was for keeps it, for the panel. */
export interface Called {
  who: string;
  lines: Line[];
  /** How long they talked, once it is over. */
  ms?: number;
}

type Ctx = Pick<ShellCtx, "store" | "ticker">;

export class Shown {
  readonly #ctx: Ctx;
  readonly #errand: Pick<Errand, "who" | "where">;
  readonly #task: number | undefined;
  #view: FarView | undefined;
  #state = "";
  #lines: Line[] = [];
  #since: number | undefined;
  #ticking = () => {};
  /** Another line from away stands in front of it. */
  #covered = false;
  /** The person closed it, or it said how it ended: nothing of the call comes back. */
  #away = false;

  constructor(ctx: Ctx, errand: Pick<Errand, "who" | "where">, task?: number) {
    this.#ctx = ctx;
    this.#errand = errand;
    this.#task = task;
  }

  /** Looking for the number. */
  finding(): void {
    this.#state = callsText(this.#lang(), "finding");
    this.#show("working", FINDING_MS);
  }

  /** It rings there, or the Mac waits for a press on Call. */
  waits(state: "calling" | "press"): void {
    const { who } = this.#errand;
    this.#state = callsText(this.#lang(), state === "press" ? "press" : "dialling", { who });
    this.#show("working");
  }

  /** Somebody answered: the clock runs. */
  answered(): void {
    this.#since = this.#ctx.ticker.now();
    this.#keep();
    this.#show("speaking");
    this.#tick();
  }

  /** The call's words so far. */
  says(lines: readonly Line[]): void {
    this.#lines = lines.map((line) => ({ ...line }));
    this.#keep();
    this.#show("speaking");
  }

  /** What the strip says now: "소담과 통화 중 · 0:07". */
  state(): string {
    if (this.#since === undefined) return this.#state;
    const lang = this.#lang();
    const time = clockSaid(this.#ctx.ticker.now() - this.#since);
    return callsText(lang, "talking", { ...whoParams(lang, this.#errand.who), time });
  }

  /** What came of it, `about` it by name and value, and the call in words for a press. */
  done(line: string, about: HudFact[] = [], problem = false): void {
    const { store, ticker } = this.#ctx;
    const lang = this.#lang();
    const ms = this.#since === undefined ? undefined : ticker.now() - this.#since;
    this.end();
    this.#keep(ms);
    const facts = [...about];
    const read = this.#lines.length > 0 && this.#task !== undefined;
    if (ms !== undefined)
      facts.push({
        label: callsText(lang, "length", { time: lengthSaid(lang, ms) }),
        ...(read ? { value: callsText(lang, "read"), open: true } : {}),
      });
    const view: FarView = {
      ring: problem ? "problem" : "done",
      line,
      desk: true,
      ...(facts.length ? { facts } : {}),
      ...(read ? { open: () => store.set({ taskPanel: true }) } : {}),
    };
    farFor(store).show(view, DONE_MS, ticker);
  }

  /** Nothing of the call shows any more. */
  end(): void {
    this.#ticking();
    this.#away = true;
    const far = farFor(this.#ctx.store);
    if (this.#view && far.view() === this.#view) far.clear();
    this.#view = undefined;
  }

  #tick(): void {
    this.#ticking = this.#ctx.ticker.after(1000, () => {
      this.#show("speaking");
      if (!this.#away) this.#tick();
    });
  }

  #show(ring: "working" | "speaking", ms = STAY_MS): void {
    if (this.#away) return;
    const { store, ticker } = this.#ctx;
    const far = farFor(store);
    const now = far.view();
    if (this.#view && now !== this.#view) {
      // Something else shows for its moment; with nothing there, the person closed the call.
      if (now) this.#covered = true;
      else if (!this.#covered) this.#away = true;
      if (now || this.#away) return;
    }
    this.#covered = false;
    const { who } = this.#errand;
    const lines = this.#lines.slice(-2).map(({ text, mine }) => ({
      text,
      ...(mine ? { hers: true as const } : {}),
      who: mine ? "Eris" : who,
    }));
    this.#view = {
      ring,
      state: this.state(),
      line: "",
      desk: true,
      ...(lines.length > 0 ? { subtitles: { app: who, lines } } : {}),
    };
    far.show(this.#view, ms, ticker);
  }

  /** Her task keeps the words, for the panel. */
  #keep(ms?: number): void {
    if (this.#task === undefined || this.#since === undefined) return;
    const called: Called = {
      who: this.#errand.who,
      lines: this.#lines,
      ...(ms === undefined ? {} : { ms }),
    };
    this.#ctx.store.set((s) => ({
      erisTasks: s.erisTasks.map((t) => (t.key === this.#task ? { ...t, called } : t)),
    }));
  }

  #lang() {
    return this.#ctx.store.get().lang;
  }
}
