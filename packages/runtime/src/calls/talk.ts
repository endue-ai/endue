/**
 * One telephone call she makes (ADR 0966), from the first ring to the goodbye. She says first that she
 * is an AI, then what she calls for; after each thing they say the brain gives the next move, and the
 * desk's rules decide whether it is taken (`rules.ts`). When there is something to decide she holds the
 * line and asks the person, and goes on with their answer. A booking counts once the time was read
 * back. Whoever they are, they wait on her: a slow answer gets a word, an unanswered question a
 * polite end. This knows nothing of the island or the bridge; `mount.ts` gives it both.
 */
import type { Language } from "@endue-ai/bridge";
import { readAnswer } from "../eris/ask-answer";
import type { Answer, AskRequest } from "../propose/asker";
import { callsText } from "./copy";
import type { Booking, Errand } from "./errand";
import { type Decision, type Line, type Move, moveOf, moveRequest } from "./moves";
import { foreign, readBack, refusal } from "./rules";
import { bookingSaid } from "./said";

/** They answer the phone with a word of their own: she lets them, this long at most. */
export const FIRST_MS = 2500;
/** More of what they say belongs to the same turn when it comes this soon. */
export const MORE_MS = 500;
/** Nothing heard for this long: she asks whether they hear her, then hangs up. */
export const SILENT_MS = 12_000;
/** The brain took this long: she says a word so the line is not dead. */
export const SLOW_MS = 3500;
/** She holds the line for the person this long, and thanks them for waiting every so often. */
export const HOLD_MS = 60_000;
export const HOLDING_MS = 20_000;
/** The most moves of one call. */
const MOVES_MOST = 40;
/** The brain may be wrong this often in a row. */
const WRONG_MOST = 3;

export type Why = "cut" | "stopped" | "noWord" | "machine" | "silent" | "failed";
/** Why a call is over before she ended it. */
export type Over = "cut" | "stopped" | "failed";
export type End =
  | { kind: "booked"; booking: Booking }
  | { kind: "answered" | "no"; summary: string }
  | { kind: "not"; why: Why };

export interface TalkDeps {
  /** The person's language. */
  lang(): Language;
  /** The person's clock, as the prompt says it. */
  now(): { text: string; ms: number };
  /** Say `text` into the call; resolves once it was said, false when her voice failed. */
  say(text: string): Promise<boolean>;
  ask(request: AskRequest): Promise<Answer>;
  /** Ask the person; undefined once `drop` was called. */
  person(
    question: string,
    choices: string[],
  ): { answer: Promise<string | undefined>; drop(): void };
  after(ms: number, run: () => void): () => void;
  /** Hear each change of the lines. */
  shown(lines: readonly Line[]): void;
  /** What came of it stands, before she says goodbye. */
  settled?(end: End): void;
}

/** How she leaves: with a word that she calls again where they still wait for an answer, and with
 * none where nobody is there to hear it. */
function goodbye(end: End): "bye" | "later" | undefined {
  if (end.kind !== "not") return "bye";
  if (end.why === "machine" || end.why === "silent") return undefined;
  return end.why === "noWord" || end.why === "failed" ? "later" : "bye";
}

const OVER = Symbol("over");
const LATE = Symbol("late");

export class Talk {
  readonly #deps: TalkDeps;
  readonly #errand: Errand;
  readonly #lines: Line[] = [];
  /** Each line of theirs by the recogniser's number, where it stands in the call. */
  readonly #theirs = new Map<number, Line>();
  readonly #decided: Decision[] = [];
  /** How many lines of theirs came to their end, and how many she answered. */
  #heard = 0;
  #answered = 0;
  #speaking = false;
  #changed: (() => void)[] = [];
  #over: Over | undefined;
  #ends: () => void = () => {};
  readonly #ended = new Promise<typeof OVER>((resolve) => {
    this.#ends = () => resolve(OVER);
  });

  constructor(deps: TalkDeps, errand: Errand) {
    this.#deps = deps;
    this.#errand = errand;
  }

  lines(): readonly Line[] {
    return this.#lines;
  }

  /** What they said, line `n` of the recogniser's, as it stands. */
  heard(n: number, text: string, final: boolean): void {
    const said = text.replace(/\s+/gu, " ").trim();
    const known = this.#theirs.get(n);
    if (said) {
      if (known) known.text = said;
      else {
        const line = { text: said };
        this.#theirs.set(n, line);
        this.#lines.push(line);
      }
      this.#deps.shown(this.#lines);
    }
    if (final && (said || known)) this.#heard += 1;
    for (const tell of this.#changed.splice(0)) tell();
  }

  /** The call is over: they hung up (or the line did), the person stopped it, or it failed. */
  over(why: Over): void {
    this.#over ??= why;
    this.#ends();
  }

  /** The call, once somebody answered it. */
  async run(): Promise<End> {
    await this.#within(FIRST_MS, () => this.#heard > 0);
    const { lang } = this.#errand;
    this.#answered = this.#heard;
    await this.#say(callsText(lang, "greeting"));
    await this.#say(this.#errand.first);
    const end = await this.#moves();
    this.#deps.settled?.(end);
    const words = goodbye(end);
    if (words && !this.#over) await this.#say(callsText(lang, words));
    return end;
  }

  async #moves(): Promise<End> {
    let wrong = 0;
    let refused: string | undefined;
    /** She said the booking back herself, and waits for their yes. */
    let back = false;
    /** The person answered or she was refused: she goes on without waiting for them. */
    let goOn = false;
    for (let n = 0; n < MOVES_MOST; n++) {
      if (!goOn) {
        const silent = await this.#theirTurn();
        if (silent) return { kind: "not", why: "silent" };
      }
      goOn = false;
      if (this.#over) return this.#cut();
      const move = await this.#think(refused);
      if (this.#over) return this.#cut();
      refused = undefined;
      const wrongWith = (why: string | undefined) => {
        wrong += 1;
        refused = why;
        goOn = true;
      };
      if (!move) wrongWith(undefined);
      else {
        const { lang } = this.#errand;
        const held = { errand: this.#errand, lang: this.#deps.lang(), decided: this.#decided };
        switch (move.next) {
          case "say": {
            const why = refusal(move.say, held);
            if (why) {
              wrongWith(why);
              break;
            }
            wrong = 0;
            if (!(await this.#say(move.say)) && !this.#over) return { kind: "not", why: "failed" };
            break;
          }
          case "ask":
            wrong = 0;
            if (!(await this.#askPerson(move.question, move.choices))) return this.#unanswered();
            goOn = true;
            break;
          case "booked": {
            const { booking } = move;
            if (foreign(booking, held).length > 0) {
              const yes = await this.#confirm(booking);
              if (yes === undefined) return this.#unanswered();
              goOn = true;
              break;
            }
            if (back || readBack(booking, this.#lines, lang)) return { kind: "booked", booking };
            back = true;
            await this.#say(
              callsText(lang, "readBack", {
                booking: bookingSaid(lang, { ...this.#named(), ...booking }, this.#deps.now().ms),
              }),
            );
            break;
          }
          case "answered":
          case "no":
            return { kind: move.next, summary: move.summary };
          default:
            return { kind: "not", why: "machine" };
        }
      }
      if (wrong >= WRONG_MOST) {
        // The brain cannot go on by itself: the person hears what they said and decides.
        const last = this.#lines.findLast((line) => !line.mine)?.text;
        if (!last || wrong > WRONG_MOST) return { kind: "not", why: "failed" };
        const who = this.#errand.who;
        const question = callsText(this.#deps.lang(), "askThem", { who, line: last });
        if (!(await this.#askPerson(question, []))) return this.#unanswered();
        goOn = true;
      }
    }
    return { kind: "not", why: "failed" };
  }

  /** The name and the number of people of the booking wanted, which one that is read back may lack. */
  #named(): Partial<Booking> {
    const { people, name } = this.#errand.booking ?? {};
    return { ...(people ? { people } : {}), ...(name ? { name } : {}) };
  }

  #cut(): End {
    return { kind: "not", why: this.#over ?? "cut" };
  }

  #unanswered(): End {
    return this.#over ? this.#cut() : { kind: "not", why: "noWord" };
  }

  /** Whether the person wants a booking they did not ask for; their word on it is a decision. */
  async #confirm(booking: Booking): Promise<boolean | undefined> {
    const lang = this.#deps.lang();
    const said = bookingSaid(lang, booking, this.#deps.now().ms);
    const question = callsText(lang, "askBook", { who: this.#errand.who, booking: said });
    const book = callsText(lang, "askBookYes");
    const answer = await this.#answer(question, [book, callsText(lang, "askBookNo")]);
    if (answer === undefined) return undefined;
    // A yes is to what the question named: its day, time and people are the person's from here on.
    const yes = answer === book;
    this.#decided.push({
      question: said,
      answer: yes ? `${answer}: ${said} (${booking.date} ${booking.time})` : answer,
    });
    return yes;
  }

  async #askPerson(question: string, choices: string[]): Promise<boolean> {
    const answer = await this.#answer(question, choices);
    if (answer !== undefined) this.#decided.push({ question, answer });
    return answer !== undefined;
  }

  /** Hold the line and ask the person; undefined when nobody answers in time or the call is over. */
  async #answer(question: string, choices: string[]): Promise<string | undefined> {
    const { lang } = this.#errand;
    const asked = this.#deps.person(question, choices);
    const holding = this.#say(callsText(lang, "hold"));
    let waited = 0;
    let off = () => {};
    const patience = new Promise<undefined>((resolve) => {
      const wait = () => {
        off = this.#deps.after(HOLDING_MS, () => {
          waited += HOLDING_MS;
          if (waited >= HOLD_MS) return resolve(undefined);
          void this.#say(callsText(lang, "holding"));
          wait();
        });
      };
      wait();
    });
    const answer = await Promise.race([asked.answer, patience, this.#ended]);
    off();
    if (typeof answer !== "string") {
      asked.drop();
      return undefined;
    }
    await holding;
    // A bare yes is to what was offered first.
    const said = readAnswer(answer, this.#deps.lang())?.kind === "yes" ? choices[0] : undefined;
    // What they said while they waited is known to the brain, and waits for no answer of its own.
    this.#answered = this.#heard;
    return said ?? answer;
  }

  /** Wait until they said something and stopped. True when they say nothing at all. */
  async #theirTurn(): Promise<boolean> {
    for (let asked = 0; asked < 2; asked++) {
      await this.#within(SILENT_MS, () => this.#heard > this.#answered);
      if (this.#over) return false;
      if (this.#heard > this.#answered) {
        await this.#settled();
        return false;
      }
      if (asked === 0) await this.#say(callsText(this.#errand.lang, "hearMe"));
    }
    return true;
  }

  /** They stopped: nothing more came for a moment, words that are still being said included. */
  async #settled(): Promise<void> {
    for (;;) {
      const said = this.#said();
      const more = await this.#within(MORE_MS, () => this.#said() !== said);
      if (!more || this.#over) break;
    }
    this.#answered = this.#heard;
  }

  #said(): string {
    return this.#lines
      .filter((line) => !line.mine)
      .map((line) => line.text)
      .join("\n");
  }

  /** The brain's next move; asked again when they went on meanwhile. */
  async #think(refused: string | undefined): Promise<Move | undefined> {
    for (let again = 0; ; again++) {
      const before = this.#heard;
      const asked = this.#deps
        .ask(
          moveRequest({
            errand: this.#errand,
            lang: this.#deps.lang(),
            now: this.#deps.now().text,
            lines: this.#lines,
            decided: this.#decided,
            refused,
          }),
        )
        .then(
          ({ value }) => moveOf(value),
          () => undefined,
        );
      let off = () => {};
      const slow = new Promise<typeof LATE>((resolve) => {
        off = this.#deps.after(SLOW_MS, () => resolve(LATE));
      });
      const first = await Promise.race([asked, slow, this.#ended]);
      off();
      if (first === OVER) return undefined;
      if (first === LATE) await this.#say(callsText(this.#errand.lang, "moment"));
      const move = first === LATE ? await Promise.race([asked, this.#ended]) : first;
      if (move === OVER) return undefined;
      // They said more while she thought: what she would answer may be past.
      if (this.#heard === before || again > 0) return move;
      await this.#settled();
    }
  }

  /** Say `text` and keep it among the lines from its first word on. */
  async #say(text: string): Promise<boolean> {
    if (this.#over) return false;
    // One line of hers at a time: a thank-you for waiting never talks over the answer.
    while (this.#speaking) await this.#more(() => !this.#speaking);
    if (this.#over) return false;
    this.#speaking = true;
    this.#lines.push({ text, mine: true });
    this.#deps.shown(this.#lines);
    const said = await Promise.race([this.#deps.say(text), this.#ended]);
    this.#speaking = false;
    this.#tell();
    return said === true;
  }

  /** Resolves once `now` holds, looked at with each thing that happens, or once the call is over. */
  async #more(now: () => boolean): Promise<void> {
    while (!now() && !this.#over)
      await Promise.race([
        new Promise<void>((resolve) => void this.#changed.push(resolve)),
        this.#ended,
      ]);
  }

  /** Whether `now` held within `ms`. */
  async #within(ms: number, now: () => boolean): Promise<boolean> {
    let late = false;
    const off = this.#deps.after(ms, () => {
      late = true;
      this.#tell();
    });
    await this.#more(() => late || now());
    off();
    return now();
  }

  #tell(): void {
    for (const tell of this.#changed.splice(0)) tell();
  }
}
