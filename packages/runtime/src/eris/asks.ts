/**
 * What Eris asks the person, one question at a time (ADR 0621): an agent's call that waits for
 * approval, a routine's held call, an endue AI task that needs input. The queue keeps them and
 * reads a line as the answer to the one in front, with the card's answers only (ADR 0623): yes
 * (once), for this conversation, no, later, all of them; the line itself (a task's input); or a
 * question back (unclear once, a tier 3 question's number, all of them when one takes a number).
 * Her own send in the turn the person started counts down instead of taking a number (ADR 0786).
 * `ask-mount.ts` says them and hears the answers; this holds no timers and touches no bridge.
 */
import type { Language, PermApprovalData } from "@endue-ai/bridge";
import type { Store } from "../shell/state";
import { type Reading, readAnswer } from "./ask-answer";
import type { HudCountdown, HudFact } from "./hud-view";

/** 2: a yes. 3: the two-digit number shown, said or typed (ADR 0444). */
export type Tier = 2 | 3;
/** What it is about, for her manner (`speakFirst`): a call is held work, a task's input is input. */
export type AskKind = "approval" | "held" | "input";

/** A call held in a request from away (ADR 0960): what it is, for the chat that asks about it. */
export interface FarAsk {
  data: PermApprovalData;
  /** It sends a message out, and nothing else that cannot be taken back. */
  sends: boolean;
}

/**
 * How her island shows a question of its own kind (ADR 0951): the strip's words, the question as
 * the island writes it (bold and all), the things it is about, and the words of its buttons. While
 * it counts down only `stop` stays, for a person she does not hear.
 */
export interface AskIsland {
  /** A function where the words go on while it waits: a call's clock. */
  state: string | (() => string);
  line?: string;
  facts?: HudFact[];
  yes?: string;
  no?: string;
  /** The answers offered to a question that takes the person's own words (`Ask.reply`): each is
   * pressed, or answered by its number or its words; any other line answers as well (ADR 0966). */
  choices?: string[];
  counting?: { state: string; stop: string };
}

export interface Ask {
  /** `approval:<id>`, `held:<id>` or `input:<id>`: a newer one with the id replaces it. */
  id: string;
  kind: AskKind;
  /** The question, as she says it. */
  line: string;
  /**
   * What she says only the beginning of (a long command, ADR 0892): all of it, and the question to
   * go with it where both are in sight.
   */
  whole?: { line: string; text: string };
  /** Whose question it is when not her own: the agent's or the routine's name (ADR 0832). */
  from?: string;
  /** Asked where the person wrote from, not at the desk, until they are back at it (`home`). */
  far?: FarAsk;
  tier: Tier;
  /** The person waits on it now (a call of the turn they started): asked first, at once. */
  urgent?: boolean;
  /** What she says back instead of her usual words (a protocol kept, ADR 0622; to a reply, `yes`);
   * an empty one says nothing. `held`: her send was stopped before its time ran out (ADR 0951). */
  replies?: { yes?: string; no?: string; held?: string };
  /** How her island shows it, where that is more than its line and allow or not (ADR 0951). */
  island?: AskIsland;
  /** A yes or a no in this question's own words ("둘 다 보내"), read before the usual ones. */
  reads?(line: string): "yes" | "no" | undefined;
  /** A task's input has neither: its `reply` takes the line. */
  yes?(): unknown;
  no?(): unknown;
  /** For this conversation, where the call offers it; a yes answers otherwise. */
  conversation?(): unknown;
  /** Her own call: a no that says more denies it, and the line goes on to her. */
  change?(line: string): unknown;
  /** A task's input: any line answers, and goes to the task as it is. */
  reply?(line: string): unknown;
  /**
   * Her own send in the turn the person started (ADR 0786): instead of the number, she says
   * `line` and goes ahead after `seconds` unless they stop her; a yes goes at once. Going ahead
   * answers `go` where it has one: silence is not a yes, so it never gives what a yes lasts for
   * (ADR 0941). With `say` she says only that, and the seconds run from the moment it shows.
   */
  pause?: { seconds: number; line: string; say?: string; go?(): unknown };
}

export type Taken =
  | { kind: "yes" | "conversation" | "no" | "later"; ask: Ask }
  | { kind: "change" | "reply"; ask: Ask; line: string }
  | { kind: "all"; ask: Ask; asks: Ask[] }
  | { kind: "again"; ask: Ask; why: "unclear" | "number" | "wrong" | "all" };

/** A choice said or typed by its number: "2", "2번". */
const CHOICE = /^([1-9])(?:번|番|号)?[.!]?$/u;

/** How long "later" puts a question off. */
export const LATER_MS = 10 * 60_000;

interface Asked {
  id: string;
  code?: number;
  unclear: number;
  /** It counts down instead of asking for its number (`Ask.pause`), and by when once it does. */
  pausing?: boolean;
  countdown?: HudCountdown;
}

export class Asks {
  #items: Ask[] = [];
  readonly #after = new Map<string, number>();
  #asked: Asked | undefined;
  readonly #listeners = new Set<() => void>();
  /** Hear when the question in front changes, or the queue does: the talk line shows it. */
  readonly #fronts = new Set<() => void>();

  /** Add a question, or replace the one with its id where it stands. */
  add(ask: Ask): void {
    const at = this.#items.findIndex((a) => a.id === ask.id);
    if (at >= 0) this.#items[at] = ask;
    else if (ask.urgent) this.#items.unshift(ask);
    else this.#items.push(ask);
    this.#changed();
  }

  /** It stopped waiting: answered elsewhere, lapsed, or its caller went. */
  drop(id: string): void {
    if (!this.has(id)) return;
    this.#items = this.#items.filter((a) => a.id !== id);
    this.#after.delete(id);
    if (this.#asked?.id === id) this.#asked = undefined;
    this.#changed();
  }

  has(id: string): boolean {
    return this.#items.some((a) => a.id === id);
  }

  list(): Ask[] {
    return [...this.#items];
  }

  /** The question in front of the person now, with its number when it takes one. */
  asked(): { ask: Ask; code?: number; pausing?: boolean; countdown?: HudCountdown } | undefined {
    const ask = this.#items.find((a) => a.id === this.#asked?.id);
    if (!ask) return undefined;
    const { code, pausing, countdown } = this.#asked ?? {};
    return {
      ask,
      ...(code ? { code } : {}),
      ...(pausing ? { pausing } : {}),
      ...(countdown ? { countdown } : {}),
    };
  }

  /** The seconds of `id`, in front and counting down, started to run. */
  counts(id: string, countdown: HudCountdown): void {
    if (this.#asked?.id !== id || !this.#asked.pausing) return;
    this.#asked.countdown = countdown;
    this.#told();
  }

  /** The question to ask next at `now`: urgent first, then the oldest not put off. */
  next(now: number): Ask | undefined {
    const ready = this.#items.filter((a) => !a.far && (this.#after.get(a.id) ?? 0) <= now);
    return ready.find((a) => a.urgent) ?? ready[0];
  }

  /** The person is at the desk: what was asked away from it is asked here as well. */
  home(): void {
    if (!this.#items.some((a) => a.far)) return;
    this.#items = this.#items.map(({ far: _, ...ask }) => ask);
    this.#changed();
  }

  /** When the first question put off comes back, if one is. */
  nextAfter(): number | undefined {
    const times = [...this.#after.values()];
    return times.length ? Math.min(...times) : undefined;
  }

  /**
   * Put `ask` in front of the person; a tier 3 one gets a new number, which it answers, unless it
   * counts down (`pausing`, ADR 0786): then a yes answers it, and so does `settle`.
   */
  put(ask: Ask, random: () => number = Math.random, pausing = false): number | undefined {
    const before = this.#asked?.id === ask.id ? this.#asked.code : undefined;
    let code: number | undefined;
    if (ask.tier === 3 && !pausing)
      do code = 10 + Math.floor(random() * 90);
      while (code === before);
    this.#after.delete(ask.id);
    this.#asked = {
      id: ask.id,
      ...(code ? { code } : {}),
      unclear: 0,
      ...(pausing ? { pausing } : {}),
    };
    this.#told();
    return code;
  }

  /** The countdown of `id`, in front, ran out: it goes ahead as a yes. */
  settle(id: string): Taken | undefined {
    const front = this.asked();
    if (front?.ask.id !== id || !front.pausing) return undefined;
    const { ask } = front;
    return this.#done({ kind: "yes", ask: ask.pause?.go ? { ...ask, yes: ask.pause.go } : ask });
  }

  /** Nothing is in front any more; the question still waits. */
  clear(): void {
    this.#asked = undefined;
    this.#told();
  }

  /** Read `line` as the answer to the question in front; undefined leaves the line to Eris. */
  take(line: string, lang: Language, now: number): Taken | undefined {
    const front = this.asked();
    const asked = this.#asked;
    if (!front || !asked) return undefined;
    const { ask, code } = front;
    const own = ask.reads?.(line);
    const read: Reading | undefined = own ? { kind: own } : readAnswer(line, lang);
    const again = (why: "unclear" | "number" | "wrong" | "all"): Taken => ({
      kind: "again",
      ask,
      why,
    });
    const choices = ask.reply ? ask.island?.choices : undefined;
    if (choices) {
      // Somebody waits on the line for it: whatever they say is the answer, "later" too.
      const n = CHOICE.exec(line.trim())?.[1];
      const said = (n && choices[Number(n) - 1]) || line.trim();
      return said ? this.#done({ kind: "reply", ask, line: said }) : undefined;
    }
    if (read?.kind === "later") return this.#later(ask, now);
    if (read?.kind === "unclear" && asked.unclear === 0) {
      asked.unclear += 1;
      return again("unclear");
    }
    if (ask.reply)
      return line.trim() ? this.#done({ kind: "reply", ask, line: line.trim() }) : undefined;
    switch (read?.kind) {
      case "number":
        if (ask.tier !== 3 || asked.pausing) return undefined;
        return read.n === code ? this.#done({ kind: "yes", ask }) : again("wrong");
      case "yes":
      case "conversation":
        if (ask.tier === 3 && !asked.pausing) return again("number");
        return this.#done({ kind: ask.conversation ? read.kind : "yes", ask });
      case "no":
        if (read.line && ask.change) return this.#done({ kind: "change", ask, line: read.line });
        return this.#done({ kind: "no", ask });
      case "all":
        return this.#all(ask) ?? again("all");
      default:
        return undefined;
    }
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Hear each time the question in front, or the queue, changes; `put` alone tells only these. */
  onFront(listener: () => void): () => void {
    this.#fronts.add(listener);
    return () => this.#fronts.delete(listener);
  }

  /** Every call that waits, each allowed once, if none takes a number; a task's input waits on. */
  #all(ask: Ask): Taken | undefined {
    const calls = this.#items.filter((a) => !a.reply);
    if (calls.some((a) => a.tier === 3)) return undefined;
    const gone = new Set(calls.map((a) => a.id));
    this.#items = this.#items.filter((a) => !gone.has(a.id));
    for (const id of gone) this.#after.delete(id);
    this.#asked = undefined;
    this.#changed();
    return { kind: "all", ask, asks: calls };
  }

  #later(ask: Ask, now: number): Taken {
    this.#after.set(ask.id, now + LATER_MS);
    this.#asked = undefined;
    this.#changed();
    return { kind: "later", ask };
  }

  #done(taken: Taken): Taken {
    this.#items = this.#items.filter((a) => a.id !== taken.ask.id);
    this.#after.delete(taken.ask.id);
    this.#asked = undefined;
    this.#changed();
    return taken;
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
    this.#told();
  }

  #told(): void {
    for (const listener of [...this.#fronts]) listener();
  }
}

const queues = new WeakMap<Store, Asks>();

/** The desk's questions, by its store. */
export function asksFor(store: Store): Asks {
  let asks = queues.get(store);
  if (!asks) {
    asks = new Asks();
    queues.set(store, asks);
  }
  return asks;
}
