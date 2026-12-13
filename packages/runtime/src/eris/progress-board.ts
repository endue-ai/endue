/**
 * Eris's tasks in flight and the progress lines they get (JV-25, ADR 0670). Her newest turn, with
 * the work it handed to other agents (which goes on after the turn ends), the routine runs the
 * person started and her protocols' runs (which say each step themselves). Each tick it shows how
 * far along the turn is on her card's working line and her HUD (a count and a percentage with a bar
 * when the steps are known, else the step in words), and
 * when a milestone's line is due (`Pacer`) it says it: aloud for a task asked by voice while her
 * voice is free (the room allows it, the person neither types nor speaks), else shown. A question
 * waiting for the person's answer goes first: no line while one waits. Her answer, once it starts,
 * ends the lines. "How far along?" is answered at any time without stopping the work.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";
import type { Helper } from "./delegation";
import {
  answerOf,
  asksProgress,
  type Facts,
  lineOf,
  type Milestone,
  mergePlan,
  milestoneOf,
  Pacer,
  planOf,
  shownOf,
  standing,
} from "./progress";

/** How long a line asked for stays on her card's working line. */
export const ASKED_MS = 6000;
/** How long after a task ended "how far along?" still answers that it finished. */
export const DONE_MS = 60_000;

const OVER = new Set<Helper["state"]>(["done", "failed", "stopped", "interrupted"]);

/** What a turn tells the progress (`turn.ts`). */
export interface TurnWatch {
  begin(spoken: boolean): void;
  /** Her answer began: no more progress lines for this turn. */
  answering(): void;
  end(): void;
  work(rows: readonly Helper[]): void;
}

/** What her card shows of the turn's progress; null puts back its own words. */
export interface ProgressView {
  text: string;
  percent?: number;
}

/** A run of a routine, as routines.changed tells it. */
export interface RunSeen {
  runId: string;
  name: string;
  state: string;
  calls: number;
  start: string;
}

/** A protocol's run (ADR 0622), as `protocol-run.ts` tells it as each step starts and as it ends. */
export interface ProtocolSeen {
  id: string;
  phrase: string;
  total: number;
  /** Steps finished. */
  done: number;
  step?: string;
  ended?: boolean;
}

export interface BoardDeps {
  lang(): Language;
  now(): number;
  /** The settings as they are now. */
  voice(): boolean;
  everyMs(): number;
  percent(): boolean;
  card: { running(): boolean; at(): string | undefined; progress(view: ProgressView | null): void };
  hud?: { progress(view: ProgressView | null): void };
  /** Her voice may be heard now: the room allows it, the person neither types nor speaks. */
  voiceFree(): boolean;
  /** A question of hers waits for the person's answer. */
  waiting(): boolean;
  /** Say a line aloud; what stops it. Absent while her profile keeps her quiet. */
  speak?(line: string): { stop(): void } | undefined;
  /** Show a line as her caption, when no turn of hers is on her card. */
  show(line: string): void;
  /** Tell a screen reader. */
  announce?(line: string): void;
}

interface Task {
  started: number;
  spoken: boolean;
  pacer: Pacer;
  facts: Facts;
  /** The last line said or shown, for the card while no count is known. */
  line?: string;
  asked?: { line: string; until: number };
  answering?: boolean;
  /** The turn ended; its handed work may still run. */
  over?: boolean;
  ended?: number;
  speech?: { stop(): void };
  /** A routine run's name and calls. */
  routine?: { name: string; calls: number };
  /** A protocol run's phrase: the run says each step itself, so the board says no lines. */
  protocol?: string;
}

const handedOf = (rows: readonly Helper[]) =>
  rows.length
    ? { over: rows.filter((r) => OVER.has(r.state)).length, total: rows.length }
    : undefined;

export class ProgressBoard implements TurnWatch {
  #turn: Task | undefined;
  readonly #runs = new Map<string, Task>();
  #shown = "";

  constructor(private readonly deps: BoardDeps) {}

  begin(spoken: boolean): void {
    this.#hush();
    const now = this.deps.now();
    this.#turn = { started: now, spoken, pacer: new Pacer(now), facts: {} };
    this.#draw();
  }

  answering(): void {
    const t = this.#turn;
    if (!t || t.answering) return;
    t.answering = true;
    this.#hush();
  }

  end(): void {
    const t = this.#turn;
    if (!t) return;
    t.over = true;
    this.#hush();
    // Her answer is said now: the work she handed off speaks again an interval after it.
    t.pacer.rest(this.deps.now());
    t.answering = false;
    this.#settle(t);
    this.#draw();
  }

  work(rows: readonly Helper[]): void {
    const t = this.#turn;
    if (!t) return;
    const handed = handedOf(rows);
    if (handed) t.facts.handed = handed;
    else delete t.facts.handed;
    this.#settle(t);
  }

  /** The brain's word on its plan (`desk.eris.progress`): for the newest task still running. */
  plan(args: unknown): boolean {
    const t = this.#live();
    if (!t) return false;
    t.facts.plan = mergePlan(t.facts.plan, planOf(args));
    this.#draw();
    return true;
  }

  /** A routine run changed: one the person started is followed while it runs. */
  run(seen: RunSeen): void {
    if (seen.start !== "person") return;
    const now = this.deps.now();
    const was = this.#runs.get(seen.runId);
    if (seen.state !== "running") {
      if (was && was.ended === undefined) was.ended = now;
      return;
    }
    const routine = { name: seen.name, calls: seen.calls };
    if (was) was.routine = routine;
    else
      this.#runs.set(seen.runId, {
        started: now,
        spoken: false,
        pacer: new Pacer(now),
        facts: {},
        routine,
      });
  }

  /** A protocol's run moved: followed with its count until it ends. */
  protocol(seen: ProtocolSeen): void {
    const now = this.deps.now();
    const was = this.#runs.get(seen.id);
    if (seen.ended) {
      if (was && was.ended === undefined) was.ended = now;
      return;
    }
    const task = was ?? { started: now, spoken: false, pacer: new Pacer(now), facts: {} };
    task.protocol = seen.phrase;
    task.facts.plan = planOf(seen);
    this.#runs.set(seen.id, task);
  }

  /** "How far along?": her answer, and whether her card shows it; undefined when not that. */
  asked(text: string): { line: string; shown: boolean } | undefined {
    if (!asksProgress(text)) return undefined;
    const { lang, now } = this.deps;
    const at = now();
    // A running protocol is what the person waits on, even while one of its steps is her turn.
    const t = this.#running().find((r) => r.protocol !== undefined) ?? this.#live();
    if (!t) {
      const last = [this.#turn, ...this.#runs.values()].some(
        (task) => task?.ended !== undefined && at - task.ended < DONE_MS,
      );
      return last ? { line: erisText(lang(), "progress.answerDone"), shown: false } : undefined;
    }
    const line = t.routine
      ? lineOf(lang(), this.#routineMilestone(t))
      : answerOf(lang(), this.#facts(t), (at - t.started) / 1000);
    if (t === this.#turn && this.deps.card.running()) {
      t.asked = { line, until: at + ASKED_MS };
      this.deps.announce?.(line);
      this.#draw();
      return { line, shown: true };
    }
    return { line, shown: false };
  }

  /** Look again: draw the standing, and say a line that is due. */
  tick(): void {
    const at = this.deps.now();
    for (const [id, run] of this.#runs)
      if (run.ended !== undefined && at - run.ended > DONE_MS) this.#runs.delete(id);
    this.#draw();
    const t = this.#turn;
    if (t && t.ended === undefined && !t.answering) {
      const m = milestoneOf(this.#facts(t));
      this.#due(t, m, at, true);
    }
    for (const run of this.#running())
      if (!run.protocol) this.#due(run, this.#routineMilestone(run), at, false);
  }

  dispose(): void {
    this.#hush();
  }

  #due(t: Task, m: Milestone, at: number, turn: boolean): void {
    const line = t.routine ? this.#routineLine(t) : lineOf(this.deps.lang(), m);
    if (!t.pacer.due(at, m, line, this.deps.everyMs()) || this.deps.waiting()) return;
    t.pacer.said(at, m, line);
    t.line = line;
    if (t.spoken && this.deps.voice() && this.deps.voiceFree())
      t.speech = this.deps.speak?.(line) ?? undefined;
    if (turn && this.deps.card.running()) this.deps.announce?.(line);
    else this.deps.show(line);
    this.#draw();
  }

  /** The newest task still running: her turn (or its handed work), else a routine or protocol run. */
  #live(): Task | undefined {
    if (this.#turn && this.#turn.ended === undefined) return this.#turn;
    return this.#running()[0];
  }

  /** The runs still going, newest first. */
  #running(): Task[] {
    return [...this.#runs.values()].reverse().filter((r) => r.ended === undefined);
  }

  #facts(t: Task): Facts {
    const at = this.deps.card.running() && t === this.#turn ? this.deps.card.at() : undefined;
    return at ? { ...t.facts, at } : t.facts;
  }

  #routineMilestone(t: Task): Milestone {
    return { kind: "step", step: `${t.routine?.name ?? ""}#${t.routine?.calls ?? 0}` };
  }

  #routineLine(t: Task): string {
    const { name = "", calls = 0 } = t.routine ?? {};
    return erisText(this.deps.lang(), "progress.routine", { name, n: calls + 1 });
  }

  /** A turn that ended is over once the work it handed off is. */
  #settle(t: Task): void {
    if (!t.over || t.ended !== undefined) return;
    const h = t.facts.handed;
    if (!h || h.over >= h.total) t.ended = this.deps.now();
  }

  #hush(): void {
    this.#turn?.speech?.stop();
    if (this.#turn) delete this.#turn.speech;
  }

  /** The card's working line and the HUD, as the newest turn stands. */
  #draw(): void {
    const t = this.#turn;
    const { lang, card, hud } = this.deps;
    let view: ProgressView | null = null;
    if (t && !t.over && card.running()) {
      const at = this.deps.now();
      if (t.asked && at >= t.asked.until) delete t.asked;
      const facts = this.#facts(t);
      const s = standing(facts);
      // A question of hers waits on the person (ADR 0621): the card says so, not that she works.
      const text = this.deps.waiting()
        ? erisText(lang(), "ask.waiting")
        : t.asked?.line || shownOf(lang(), s, this.deps.percent(), facts.at) || t.line || "";
      if (text)
        view = {
          text,
          ...(this.deps.percent() && s.percent !== undefined ? { percent: s.percent } : {}),
        };
    }
    const key = JSON.stringify(view);
    if (key === this.#shown) return;
    this.#shown = key;
    card.progress(view);
    hud?.progress(view);
  }
}
