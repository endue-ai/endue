/**
 * How she speaks a spoken turn's answer (ADR 0611). When the brain is late she says a short ack
 * ("네, 볼게요"); her answer is spoken sentence by sentence while the brain still streams it, and
 * each sentence shows as soul text when her voice begins it. The times from the person's last word
 * to her first sound (the ack's, and the answer's) are reported once her answer sounds. While her
 * voice plays through the desk, the person can cut in over her (`barge.ts`, ADR 0610); "계속해"
 * then goes on from the sentence she was in, and "다시 말해" says her last answer again
 * (`talk-again.ts`, ADR 0612). A turn whose deps give no streaming voice says its answer whole,
 * once it is in, as before.
 */
import type { Language } from "@endue-ai/bridge";
import { wordTimes } from "../bridge/browser";
import type { WordTime } from "../bridge/types";
import { ACK_AFTER_MS } from "./ack";
import { Barge } from "./barge";
import { syllablePulses } from "./mouth";
import { ReplyStream } from "./reply-stream";
import { Again } from "./talk-again";
import type { Ear, Measured, Reply, Speech, SpeechQueue, TalkDeps } from "./talk-types";

/** Speaking time per character when the answer has no timestamps (and to time syllables). */
const MS_PER_CHAR: Partial<Record<Language, number>> = { ko: 140, ja: 120, zh: 180 };
const LATIN_MS_PER_CHAR = 62;
/** After the estimated last syllable, the line is still being said for this long. */
const TAIL_MS = 400;
/** A voice that never says it finished is given up on this long after the estimate. */
export const SPEECH_GRACE_MS = 6000;

/** Where a turn's answer stands: still to come, being said, said, or failed (`Reply.reason`). */
export type Spoken = "thinking" | "speaking" | "said" | "failed";

/** What she was saying when she was cut: the answer so far, and its words from her sentence on. */
export interface Where {
  turn: number;
  text: string;
  from: string;
}

const SENTENCE_END = /[.!?。！？\n]/gu;

/** `text` from the start of the sentence that holds character `at`. */
function sentenceFrom(text: string, at: number): string {
  let start = 0;
  for (const end of text.slice(0, at).matchAll(SENTENCE_END)) start = (end.index ?? 0) + 1;
  return text.slice(start).trim();
}

export class Speaker {
  readonly #deps: TalkDeps;
  readonly #barge: Barge;
  readonly #cut: (ear: Ear) => void;
  /** Bumped by every turn and every stop, so a late answer or voice of an old one is dropped. */
  #turn = 0;
  #lang: Language = "en";
  #now = 0;
  /** When the person's line ended (their last word, or the click), and when she began to think. */
  #end = 0;
  #thought = 0;
  /** The line went to the brain: an ack may come while it thinks. */
  #brain = false;
  #ack: Speech | null | undefined;
  #acking = false;
  /** Streaming: the reply's sentences, her voice for them, and those not handed to it yet. */
  #stream: ReplyStream | undefined;
  #queue: SpeechQueue | undefined;
  #held: string[] = [];
  #given = 0;
  #ended = false;
  #queueDone = false;
  /** A whole line said at once, where nothing streams. */
  #reply: Reply | undefined;
  #failed: Reply | undefined;
  #speaking = false;
  #voiceAt: { at: number; text: string } | undefined;
  #speech: Speech | undefined;
  #until = 0;
  #run: Measured = { approximate: false };
  /** Sounds that began since the last frame: timed at the next frame, so never too early. */
  #marks: ["ack" | "answer", boolean][] = [];
  /** The answer so far; the streamed sentence being said; a whole line's start and word times. */
  #text = "";
  #current = "";
  #saying: { start: number; words: readonly WordTime[] } | undefined;
  /** What "go on" and "say that again" pick up; it outlives every turn. */
  readonly #pickUp = new Again();

  constructor(deps: TalkDeps, cut: (ear: Ear) => void) {
    this.#deps = deps;
    this.#barge = new Barge(deps);
    this.#cut = cut;
  }

  /** A new turn thinks from `now`; the person's line ended at `end`. Returns the turn's number. */
  begin(end: number, now: number, lang: Language): number {
    this.stop();
    this.#end = end;
    this.#thought = this.#now = now;
    this.#lang = lang;
    return this.#turn;
  }

  /** The line goes to the brain: an ack may follow, and the answer streams where it can. */
  toBrain(turn: number): void {
    if (turn !== this.#turn) return;
    this.#brain = true;
    const queue = this.#deps.voiceQueue?.(this.#lang);
    if (!queue) return;
    this.#queue = queue;
    this.#stream = new ReplyStream(this.#lang);
    queue.onBegin?.((index, text, exact) => this.#begun(turn, index, text, exact));
    void queue.done.then(() => {
      if (turn === this.#turn) this.#queueDone = true;
    });
  }

  /** The answer so far, while the brain streams it. */
  soFar(turn: number, text: string): void {
    if (turn !== this.#turn || !this.#stream || this.#ended) return;
    this.#text = text;
    this.#held.push(...this.#stream.more(text));
    this.#handOver();
  }

  /** The whole answer. A cut one's grows what "go on" says. */
  answered(turn: number, reply: Reply): void {
    if (!reply.reason) this.#pickUp.answer(turn, reply.text, turn === this.#turn && this.#brain);
    if (turn !== this.#turn) return;
    if (reply.reason) {
      this.#failed = reply;
      return;
    }
    this.#text = reply.text;
    if (!this.#stream || (this.#given === 0 && !this.#held.length && !reply.text.trim())) {
      this.#dropQueue();
      this.#reply = reply;
      return;
    }
    this.#held.push(...this.#stream.end(reply.text));
    this.#ended = true;
    this.#handOver();
  }

  /** A line said at once, now, with no thinking before it. */
  say(reply: Reply, now: number, lang: Language): void {
    const turn = this.begin(now, now, lang);
    this.answered(turn, reply);
    this.update(now, true);
  }

  /** The turn failed: what it said, once its answer came in; undefined otherwise. */
  get failed(): Reply | undefined {
    return this.#failed;
  }

  /** Once per frame while she thinks or speaks; `ready`, thinking has shown long enough. */
  update(now: number, ready: boolean): Spoken {
    this.#now = now;
    this.#mark();
    const spoken = this.#spoken(now, ready);
    this.#mark();
    return spoken;
  }

  #spoken(now: number, ready: boolean): Spoken {
    if (!this.#speaking) {
      if (this.#failed) return ready ? "failed" : "thinking";
      const inHand = this.#held.length > 0 || this.#reply !== undefined;
      if (this.#brain && this.#ack === undefined && !inHand && now >= this.#thought + ACK_AFTER_MS)
        this.#sayAck();
      if (!ready || !inHand) return "thinking";
      this.#speaking = true;
      if (this.#reply) this.#line(this.#reply);
      else this.#handOver();
    }
    if (this.#voiceAt && now >= this.#voiceAt.at) this.#say(this.#voiceAt.text);
    if (this.#failed) return "failed";
    if (!this.#over(now)) return "speaking";
    this.#settle();
    return "said";
  }

  /** Whether all of the answer was said, and its soul text shown. */
  #over(now: number): boolean {
    if (now < this.#until) return false;
    if (this.#queue) return this.#queueDone && this.#ended;
    const said =
      !this.#speech || (!this.#speech.waitForEnd && now >= this.#until + SPEECH_GRACE_MS);
    return said && !this.#voiceAt;
  }

  /** The answer was said: the turn lets go of her voice without stopping it. */
  #settle(): void {
    this.#queue = undefined;
    this.#speech = undefined;
    this.stop();
  }

  /** Whether her answer began: the turn is speaking, so a stop hushes her. */
  get speaking(): boolean {
    return this.#speaking;
  }

  /** Whether a line of hers sounds now: her ack, or her answer. */
  get voiced(): boolean {
    return this.#acking || this.#speaking;
  }

  /** The person cut in over her at `now`: "go on" resumes from her sentence, once, next. */
  cutAt(now: number): void {
    this.#pickUp.cut(this.where(now));
  }

  /** A stop or a halt: "go on" has nothing to resume. */
  drop(): void {
    this.#pickUp.drop();
  }

  /** "Go on" or "say that again" as `line`: said with no brain; false when it is neither. */
  again(turn: number, line: string): boolean {
    const reply = this.#pickUp.take(line, this.#lang);
    if (reply) this.answered(turn, reply);
    return reply !== null;
  }

  /** What she is saying at `now`, for "go on" after a cut-in (ADR 0612); undefined when nothing. */
  where(now: number): Where | undefined {
    if (!this.#speaking || !this.#text.trim()) return undefined;
    const text = this.#text;
    if (this.#current) {
      const at = text.indexOf(this.#current);
      return { turn: this.#turn, text, from: at >= 0 ? text.slice(at).trim() : this.#current };
    }
    // A whole line: the last word begun by now, found in the text.
    let at = 0;
    for (const word of this.#saying?.words ?? []) {
      if (word.at > now - (this.#saying?.start ?? now)) break;
      const found = text.indexOf(word.word, at);
      if (found >= 0) at = found + 1;
    }
    return { turn: this.#turn, text, from: sentenceFrom(text, at) };
  }

  /** The turn ended, or was cut: nothing more of it is said. */
  stop(): void {
    this.#turn++;
    this.#barge.close();
    this.#ack?.stop();
    this.#dropQueue();
    this.#speech?.stop();
    this.#ack = undefined;
    this.#acking = false;
    this.#brain = false;
    this.#held = [];
    this.#given = 0;
    this.#ended = false;
    this.#reply = undefined;
    this.#failed = undefined;
    this.#speaking = false;
    this.#voiceAt = undefined;
    this.#speech = undefined;
    this.#until = 0;
    this.#run = { approximate: false };
    this.#marks = [];
    this.#text = "";
    this.#current = "";
    this.#saying = undefined;
  }

  /** Times the sounds that began, from the person's last word; her answer's is reported. */
  #mark(): void {
    for (const [what, exact] of this.#marks.splice(0)) {
      if (this.#run[what] !== undefined) continue;
      if (!exact) this.#run.approximate = true;
      this.#run[what] = this.#now - this.#end;
      if (what === "ack") continue;
      this.#deps.measured?.({ ...this.#run });
    }
  }

  #dropQueue(): void {
    this.#queue?.stop();
    this.#queue = undefined;
    this.#stream = undefined;
    this.#queueDone = false;
  }

  #sayAck(): void {
    const turn = this.#turn;
    const ack = this.#deps.ack?.(this.#lang) ?? null;
    this.#ack = ack;
    if (!ack) return;
    this.#acking = true;
    const handed = this.#now;
    let begun = false;
    ack.onBegin?.((index, _text, exact) => {
      if (turn !== this.#turn || index > 0 || begun) return;
      begun = true;
      this.#marks.push(["ack", exact]);
    });
    const over = () => {
      if (turn !== this.#turn) return;
      if (!begun) {
        this.#run.ack = handed - this.#end;
        this.#run.approximate = true;
      }
      this.#acking = false;
      this.#handOver();
    };
    void ack.done.then(over, over);
  }

  /** Hands what is held to her voice, once she speaks and her ack is over. */
  #handOver(): void {
    const queue = this.#queue;
    if (!queue || !this.#speaking || this.#acking) return;
    if (this.#given === 0 && this.#held.length) this.#barge.listen(queue, (ear) => this.#cut(ear));
    for (const sentence of this.#held.splice(0)) {
      queue.push(sentence);
      this.#given++;
    }
    if (this.#ended) queue.end();
  }

  /** A sentence of the streamed answer began to sound: its soul text, and her first sound. */
  #begun(turn: number, index: number, text: string, exact: boolean): void {
    if (turn !== this.#turn) return;
    if (index === 0 && this.#brain) this.#marks.push(["answer", exact]);
    this.#current = text;
    this.#show(text, undefined);
  }

  /** Soul text and pulses for `text`; returns when it starts. */
  #show(text: string, given: Reply["words"]): number {
    const ms = MS_PER_CHAR[this.#lang] ?? LATIN_MS_PER_CHAR;
    const words = given?.length ? given : wordTimes(text, ms);
    const start = this.#deps.line(text, words, syllablePulses(words, ms));
    const last = words.at(-1);
    this.#until = start + (last ? last.at + last.word.length * ms : 0) + TAIL_MS;
    return start;
  }

  /** A whole line: its soul text now, her voice when the soul text starts. */
  #line(reply: Reply): void {
    const start = this.#show(reply.text, reply.words);
    const ms = MS_PER_CHAR[this.#lang] ?? LATIN_MS_PER_CHAR;
    this.#saying = { start, words: reply.words?.length ? reply.words : wordTimes(reply.text, ms) };
    this.#reply = undefined;
    this.#voiceAt = { at: start, text: reply.text };
  }

  #say(text: string): void {
    const turn = this.#turn;
    this.#voiceAt = undefined;
    const speech = this.#deps.voice(text, this.#lang) ?? undefined;
    this.#speech = speech;
    void speech?.done.finally(() => {
      if (turn === this.#turn) this.#speech = undefined;
    });
    if (speech) this.#barge.listen(speech, (ear) => this.#cut(ear));
  }
}
