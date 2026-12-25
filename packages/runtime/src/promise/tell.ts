/**
 * How Eris says a promise that came due (ADR 0650). The person asked for it, so the feed's manner,
 * daily limit and gap do not hold it back; the room does. Through the attention gate (ADR 0630)
 * every promise counts as urgent: while her voice is held (a meeting, a shared screen, focus) a
 * chime and a card on her HUD tell it now, and she says it once her voice is free, more than one
 * as one line. A locked screen, or her own turn (she listens or thinks), holds it until that
 * ends. A promise cancelled while it waits is not said. Each one is put in the feed as told, so
 * "what did I miss" lists it.
 */
import type { Language } from "@endue-ai/bridge";
import { Gate } from "../attention/gate";
import type { Attention } from "../attention/state";
import { dueLine, shortOf } from "./copy";
import type { Pledge } from "./types";

export interface TellOut {
  /** Say a line aloud (and on her card). */
  say(line: string): void;
  /** Show a line without a sound: on her card and as a card on her HUD. */
  show(line: string): void;
  /** The chime of a promise kept (an earcon). */
  chime(): void;
}

export interface TellDeps {
  out: TellOut;
  lang(): Language;
  attention?: Attention;
  /** The screen is locked. */
  locked(): boolean;
  /** She listens or thinks for a turn. */
  busy(): boolean;
  /** Whether the promise still stands (not cancelled). */
  stands(id: string): boolean;
  /** Put a told promise in the feed. */
  record?(pledge: Pledge, line: string): void;
  now(): number;
}

interface Waiting {
  id: string;
  line: string;
  short: string;
}

export class Teller {
  readonly #deps: TellDeps;
  readonly #gate: Gate | undefined;
  readonly #waiting: Waiting[] = [];
  /** Where the gate's lines go: each with the chime first. */
  readonly #out: { say(line: string): void; show(line: string): void };

  constructor(deps: TellDeps) {
    this.#deps = deps;
    const out = {
      say: (line: string) => {
        deps.out.chime();
        deps.out.say(line);
      },
      show: (line: string) => {
        deps.out.chime();
        deps.out.show(line);
      },
    };
    this.#gate = deps.attention ? new Gate(deps.attention, out, deps.lang) : undefined;
    this.#out = out;
  }

  /** Tell a promise that came due: said, shown or held, as the moment allows. */
  tell(pledge: Pledge): "say" | "show" | "hold" {
    const line = dueLine(pledge, this.#deps.now());
    this.#deps.record?.(pledge, line);
    const waiting = { id: pledge.id, line, short: shortOf(pledge, this.#deps.now()) };
    if (this.#deps.locked() || this.#deps.busy()) {
      this.#waiting.push(waiting);
      return "hold";
    }
    return this.#offer(waiting);
  }

  /** The lines that wait for the screen or her turn. */
  waiting(): readonly string[] {
    return this.#waiting.map((w) => w.line);
  }

  /** The screen unlocked or her turn ended: what waited goes on to the room. */
  again(): void {
    if (this.#waiting.length === 0 || this.#deps.locked() || this.#deps.busy()) return;
    const ready = this.#waiting.splice(0).filter((w) => this.#deps.stands(w.id));
    for (const w of ready) this.#offer(w);
  }

  dispose(): void {
    this.#gate?.dispose();
  }

  #offer(w: Waiting): "say" | "show" | "hold" {
    if (!this.#gate) {
      this.#out.say(w.line);
      return "say";
    }
    const stands = () => this.#deps.stands(w.id);
    return this.#gate.offer({ line: w.line, short: w.short, urgent: true, stands });
  }
}
