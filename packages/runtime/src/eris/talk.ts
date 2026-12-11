/**
 * A spoken turn with Eris, started by clicking her. She asks for the microphone, listens once the
 * person allows it, showing the words so far, thinks (the brain answers the words she heard, as a
 * typed line), and speaks (soul text, one pulse per syllable, the platform's voice when the profile
 * allows it). She never answers with a placeholder (FT-02, ADR 0406): a voice without words is "I
 * didn't catch that", a computer that cannot turn speech into words opens the talk line instead,
 * and a failed answer is the turn's own line (ADR 0405). Nothing says she listens while the
 * question is open or after a no: a refusal ends the turn with a line saying she can be typed to
 * (issue 161). Each phase from listening on is one of her states, so the mesh flows from listening
 * to thinking to speaking. Time comes in through `toggle(now)` and `update(now)`, so tests drive it
 * frame by frame.
 */
import { type AudioLang, LANGUAGES, type Language, spokenLanguage } from "@endue-ai/bridge";
import { wordTimes } from "../bridge/browser";
import type { Bands, BrainTurnReason, WordTime } from "../bridge/types";
import { erisText } from "./copy";
import { syllablePulses } from "./mouth";
import type { ErisState } from "./states";

/** `asking`: the microphone question is open, and she does not listen yet. */
export type TalkPhase = "off" | "asking" | "listening" | "thinking" | "speaking";
/** A language she hears and speaks; she writes in every one of the desk's (ADR 0458). */
export type TalkLang = AudioLang;

/** Where the user's voice comes from during a turn. */
export interface Ear {
  /** Nine band energies (0..1) at `now`. */
  bands(now: number): Bands;
  /** Stop listening; resolves with the final words ("" when none were heard). */
  close(): Promise<string>;
  /** False for the recorded sample voice. */
  readonly live: boolean;
  /** Whether it turns speech into words. */
  readonly words: boolean;
  /** The words heard so far. */
  interim(): string;
}

/** The platform's voice saying a line. */
export interface Speech {
  readonly done: Promise<void>;
  readonly waitForEnd?: boolean;
  stop(): void;
}

export interface Reply {
  text: string;
  words?: WordTime[];
  /** Set when the turn failed: `text` is then its own sentence (ADR 0405). */
  reason?: BrainTurnReason;
}

/**
 * What asking for the microphone gave: the microphone; `none`, allowed but with no microphone to
 * open; `refused`, the person or the OS said no to the microphone; `unheard`, this computer cannot
 * turn speech into words, so no microphone was opened; `speech-refused`, the OS refused speech
 * recognition.
 */
export type Opened = Ear | "none" | "refused" | "unheard" | "speech-refused";

/** What hands-free use made of a heard line (voice.hear, ADR 0444). */
export interface HandsFreeHeard {
  /** `quiet`: nothing to show; `shown`: handled; `eris`: run a turn with `text`. */
  heard: "quiet" | "shown" | "eris";
  line?: string;
  mark?: "done" | "working" | "asking" | "problem";
  text?: string;
}

/** Hands-free use: every heard line goes to it first, and she listens again after each. */
export interface HandsFree {
  hear(text: string, final: boolean, lang: TalkLang): Promise<HandsFreeHeard>;
}

export interface TalkDeps {
  lang(): Language;
  /** Hands-free use while the person has it on; undefined otherwise. */
  handsFree?(): HandsFree | undefined;
  /** False where her name, not the end of a line, opens her ear again (ADR 0503). */
  listensAgain?(): boolean;
  /** The one line and mark a heard line ended with. */
  shown?(line: string, mark: NonNullable<HandsFreeHeard["mark"]>): void;
  /** Ask for the microphone and open it once the person allows it. */
  openEar(signal: AbortSignal): Promise<Opened>;
  answer(heard: string): Promise<Reply>;
  /** The words heard so far, shown under her; "" when there are none. */
  hearing(words: string): void;
  /**
   * She cannot hear words here: say `line` (once a session; null after) and open the talk line
   * with the caret in it.
   */
  typeInstead(line: string | null): void;
  /** A failed turn: its own sentence, and the command that fixes it. */
  failed(text: string, reason: BrainTurnReason): void;
  /** Show the line as soul text with these pulses (ms after it starts); returns when it starts. */
  line(text: string, words: WordTime[], pulses: number[]): number;
  /** Say the line aloud; null when there is no voice, or she does not speak `lang`. */
  voice(text: string, lang: Language): Speech | null;
  setState(state: ErisState): void;
  /** Stop the soul text and the pulses that have not left the core. */
  hush(): void;
}

/** Mean band energy above this is speech. */
export const SPEECH_LEVEL = 0.1;
/** Silence this long after speech ends listening. */
export const END_SILENCE_MS = 1100;
/** Nothing heard for this long ends listening. */
export const NO_SPEECH_MS = 8000;
export const MAX_LISTEN_MS = 15000;
/** Hands-free: words that stood unchanged this long are tried as a command before the line ends. */
export const HOLD_MS = 350;
/** Thinking shows at least this long, so it reads even when the answer is instant. */
export const MIN_THINK_MS = 1100;
/** Speaking time per character when the answer has no timestamps (and to time syllables). */
const MS_PER_CHAR: Partial<Record<Language, number>> = { ko: 140, ja: 120, zh: 180 };
const LATIN_MS_PER_CHAR = 62;
/** After the estimated last syllable, the line is still being said for this long. */
const TAIL_MS = 400;
/** A voice that never says it finished is given up on this long after the estimate. */
export const SPEECH_GRACE_MS = 6000;

/** One of her lines in every language, from Eris's catalogs (`eris.talk.*`). */
const lines = (key: "nothing" | "refused" | "unheard" | "speechRefused" | "failed") =>
  Object.fromEntries(LANGUAGES.map((lang) => [lang, erisText(lang, `talk.${key}`)])) as Record<
    Language,
    string
  >;

/** What she says when she heard a voice and no words; short enough for one line of soul text. */
export const NOTHING_LINES = lines("nothing");
/** What she says when the person did not allow the microphone, or there is none. */
export const REFUSED_LINES = lines("refused");
/** What she says, once a session, when this computer cannot turn speech into words. */
export const UNHEARD_LINES = lines("unheard");
/** What she says when the OS refused speech recognition: where to turn it on, or type. */
export const SPEECH_REFUSED_LINES = lines("speechRefused");
/** What she says when the answer itself could not be had (the bridge failed). */
export const FAILED_LINES = lines("failed");

const SILENT: Bands = Object.freeze([0, 0, 0, 0, 0, 0, 0, 0, 0]);
const mean = (b: Bands) => b.reduce((a, v) => a + v, 0) / Math.max(1, b.length);

export class Talk {
  readonly #deps: TalkDeps;
  #phase: TalkPhase = "off";
  /** Bumped by every new turn and every stop, so late answers from an old turn are dropped. */
  #turn = 0;
  #now = 0;
  #ear: Ear | undefined;
  /** Whether she said, this session, that she cannot hear words here. */
  #toldUnheard = false;
  #since = 0;
  #heard = false;
  #lastLoud = 0;
  #reply: Reply | undefined;
  #voiceAt: { at: number; text: string } | undefined;
  #speech: Speech | undefined;
  #opening?: AbortController;
  #until = 0;
  /** Hands-free: the words so far, since when they stand, and whether they were tried. */
  #partial = { text: "", since: 0, tried: false };

  constructor(deps: TalkDeps) {
    this.#deps = deps;
  }

  get phase(): TalkPhase {
    return this.#phase;
  }

  /**
   * A click: ask for the microphone and listen; while listening, stop and answer; while the
   * question is open, nothing (one question at a time); otherwise start over.
   */
  toggle(now: number): void {
    this.#now = now;
    if (this.#phase === "asking") return;
    if (this.#phase === "listening") {
      this.#think(now);
      return;
    }
    this.#stop();
    this.#listen(now);
  }

  /** Escape, or the user talking over her: end the turn where it is. */
  cancel(): void {
    if (this.#phase === "off") return;
    this.#stop();
    this.#deps.setState("idle");
  }

  dispose(): void {
    this.#stop();
  }

  /** Once per frame. Returns the user's bands while she listens, silence otherwise. */
  update(now: number): Bands {
    this.#now = now;
    if (this.#phase === "listening") return this.#listening(now);
    if (this.#phase === "thinking" && this.#reply && now >= this.#since + MIN_THINK_MS) {
      this.#speak(this.#reply);
    }
    if (this.#phase === "speaking") {
      if (this.#voiceAt && now >= this.#voiceAt.at) this.#say(this.#voiceAt.text);
      const said =
        !this.#speech || (!this.#speech.waitForEnd && now >= this.#until + SPEECH_GRACE_MS);
      if (said && !this.#voiceAt && now >= this.#until) {
        this.#speech = undefined;
        this.#phase = "off";
        this.#again();
      }
    }
    return SILENT;
  }

  #listen(_now: number): void {
    const turn = ++this.#turn;
    this.#phase = "asking";
    this.#heard = false;
    this.#partial = { text: "", since: this.#now, tried: false };
    this.#deps.hearing("");
    const arrive = (opened: Opened) => {
      if (turn !== this.#turn || this.#phase !== "asking") {
        if (typeof opened === "object") void opened.close();
        return;
      }
      if (opened === "refused" || opened === "none") {
        this.#speak({ text: REFUSED_LINES[this.#deps.lang()] });
        return;
      }
      if (opened === "unheard" || opened === "speech-refused" || !opened.words) {
        if (typeof opened === "object") void opened.close();
        this.#typeInstead(opened === "speech-refused");
        return;
      }
      // The clock starts once she can hear: a permission prompt is not silence.
      this.#phase = "listening";
      this.#since = this.#now;
      this.#lastLoud = this.#now;
      this.#ear = opened;
      this.#deps.setState("listening");
    };
    this.#opening = new AbortController();
    this.#deps.openEar(this.#opening.signal).then(arrive, () => arrive("refused"));
  }

  #listening(now: number): Bands {
    if (!this.#ear) return SILENT;
    const bands = this.#ear.bands(now);
    this.#deps.hearing(this.#ear.interim());
    if (mean(bands) > SPEECH_LEVEL) {
      this.#heard = true;
      this.#lastLoud = now;
    }
    const ended =
      (this.#heard && now - this.#lastLoud > END_SILENCE_MS) ||
      (!this.#heard && now - this.#since > NO_SPEECH_MS) ||
      now - this.#since > MAX_LISTEN_MS;
    if (ended) this.#think(now);
    else this.#early(now);
    return bands;
  }

  /**
   * Hands-free: once the words so far stood for `HOLD_MS`, they are tried as a command; one that
   * ran ends this line, and she listens for the next.
   */
  #early(now: number): void {
    const free = this.#deps.handsFree?.();
    const text = this.#ear?.interim().trim() ?? "";
    if (!free || !text) return;
    if (text !== this.#partial.text) {
      this.#partial = { text, since: now, tried: false };
      return;
    }
    if (this.#partial.tried || now - this.#partial.since < HOLD_MS) return;
    this.#partial.tried = true;
    const turn = this.#turn;
    void free.hear(text, false, spokenLanguage(this.#deps.lang())).then(
      (made) => {
        if (made.heard !== "shown" || turn !== this.#turn || this.#phase !== "listening") return;
        this.#show(made);
        this.#stop();
        this.#again();
      },
      () => {},
    );
  }

  #show(made: HandsFreeHeard): void {
    if (made.line && made.mark) this.#deps.shown?.(made.line, made.mark);
  }

  /** Hands-free: a line ended, so she listens for the next one. */
  #again(): void {
    if (this.#phase !== "off" || !this.#deps.handsFree?.() || this.#deps.listensAgain?.() === false)
      return;
    this.#deps.setState("idle");
    this.#listen(this.#now);
  }

  #think(now: number): void {
    const turn = this.#turn;
    const ear = this.#ear;
    this.#ear = undefined;
    this.#phase = "thinking";
    this.#since = now;
    this.#reply = undefined;
    this.#deps.setState("thinking");
    const lang = this.#deps.lang();
    void (async () => {
      const text = ((await ear?.close().catch(() => "")) ?? "").trim();
      if (turn !== this.#turn) return;
      // The final words stay under her as the turn's first line.
      this.#deps.hearing(text);
      const free = this.#deps.handsFree?.();
      let said = text;
      if (free) {
        // Hands-free: a command runs with no turn of hers, and silence is not an answer.
        const made: HandsFreeHeard = text
          ? await free
              .hear(text, true, spokenLanguage(lang))
              .catch((): HandsFreeHeard => ({ heard: "eris", text }))
          : { heard: "quiet" };
        if (turn !== this.#turn || this.#phase !== "thinking") return;
        if (made.heard !== "eris") {
          this.#show(made);
          this.#phase = "off";
          this.#again();
          return;
        }
        said = made.text ?? text;
      }
      const reply: Reply = said
        ? await this.#deps
            .answer(said)
            .catch((): Reply => ({ text: FAILED_LINES[lang], reason: "failed" }))
        : { text: NOTHING_LINES[lang] };
      if (turn === this.#turn && this.#phase === "thinking") this.#reply = reply;
    })();
  }

  /**
   * She cannot hear words here: once a session she says so; the talk line opens every time. When
   * the OS refused speech recognition she says that, and where to allow it, every time.
   */
  #typeInstead(refused: boolean): void {
    const told = this.#toldUnheard && !refused;
    this.#toldUnheard = true;
    this.#phase = "off";
    this.#deps.setState("idle");
    const lang = this.#deps.lang();
    this.#deps.typeInstead(
      told ? null : refused ? SPEECH_REFUSED_LINES[lang] : UNHEARD_LINES[lang],
    );
  }

  #speak(reply: Reply): void {
    if (reply.reason) {
      this.#phase = "off";
      this.#reply = undefined;
      this.#deps.failed(reply.text, reply.reason);
      this.#again();
      return;
    }
    const ms = MS_PER_CHAR[this.#deps.lang()] ?? LATIN_MS_PER_CHAR;
    const words = reply.words?.length ? reply.words : wordTimes(reply.text, ms);
    const start = this.#deps.line(reply.text, words, syllablePulses(words, ms));
    const last = words.at(-1);
    this.#phase = "speaking";
    this.#reply = undefined;
    this.#voiceAt = { at: start, text: reply.text };
    this.#until = start + (last ? last.at + last.word.length * ms : 0) + TAIL_MS;
  }

  #say(text: string): void {
    const turn = this.#turn;
    this.#voiceAt = undefined;
    const speech = this.#deps.voice(text, this.#deps.lang()) ?? undefined;
    this.#speech = speech;
    void speech?.done.finally(() => {
      if (turn === this.#turn) this.#speech = undefined;
    });
  }

  #stop(): void {
    this.#opening?.abort();
    this.#turn++;
    void this.#ear?.close().catch(() => {});
    this.#ear = undefined;
    this.#speech?.stop();
    this.#speech = undefined;
    if (this.#phase === "speaking") this.#deps.hush();
    this.#voiceAt = undefined;
    this.#reply = undefined;
    this.#phase = "off";
  }
}
