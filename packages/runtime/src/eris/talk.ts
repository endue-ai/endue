/**
 * A spoken turn with Eris, started by clicking her. She asks for the microphone, listens once the
 * person allows it, showing the words so far, thinks (the brain answers the words she heard, as a
 * typed line), and speaks (soul text, one pulse per syllable, the platform's voice when the profile
 * allows it). She never answers with a placeholder (FT-02, ADR 0406): a voice without words is "I
 * didn't catch that", a computer that cannot turn speech into words opens the talk line instead,
 * and a failed answer is the turn's own line (ADR 0405). Nothing says she listens while the
 * question is open or after a no: a refusal ends the turn with a line saying she can be typed to
 * (issue 161). Each phase from listening on is one of her states, so the mesh flows from listening
 * to thinking to speaking. Where her name opens her ear, a line that ran keeps it open for the
 * follow-up window (ADR 0601): the next line needs no name, and silence through it ends it without a
 * word. Where her voice plays through the desk, the person can cut in over her (`barge.ts`, ADR
 * 0610). Time comes in through `toggle(now)` and `update(now)`, so tests drive it frame by frame.
 * A question back from hands-free use (`say`) is her reply, and the answer is the next line.
 */
import { LANGUAGES, type Language, spokenLanguage } from "@endue-ai/bridge";
import { wordTimes } from "../bridge/browser";
import type { Bands } from "../bridge/types";
import { Barge } from "./barge";
import { erisText } from "./copy";
import { syllablePulses } from "./mouth";
import type { Ear, HandsFreeHeard, Opened, Reply, Speech, TalkDeps } from "./talk-types";

/** `asking`: the microphone question is open, and she does not listen yet. */
export type TalkPhase = "off" | "asking" | "listening" | "thinking" | "speaking";
/** A language she hears and speaks: every one of the desk's (ADR 0458, ADR 0493). */
export type TalkLang = Language;

export type {
  Ear,
  HandsFree,
  HandsFreeHeard,
  Opened,
  Reply,
  Speech,
  TalkDeps,
} from "./talk-types";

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
type Lines = Record<Language, string>;
const lines = (key: "nothing" | "refused" | "unheard" | "speechRefused" | "failed"): Lines =>
  Object.fromEntries(LANGUAGES.map((lang) => [lang, erisText(lang, `talk.${key}`)])) as Lines;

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
  /** This listen is a follow-up window: how long it waits for a first word (ms); 0 when not. */
  #window = 0;
  /** Her ear opened this turn, so a follow-up window may open after it. */
  #opened = false;
  /** This listen follows a cut-in: silence after it ends the turn without a word. */
  #cutIn = false;
  readonly #barge: Barge;

  constructor(deps: TalkDeps) {
    this.#deps = deps;
    this.#barge = new Barge(deps);
  }

  get phase(): TalkPhase {
    return this.#phase;
  }

  /** While a follow-up window waits for a first word, the share of it left (1 to 0); else null. */
  followLeft(now: number): number | null {
    if (this.#phase !== "listening" || this.#window <= 0 || this.#heard) return null;
    return Math.max(0, 1 - (now - this.#since) / this.#window);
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
        this.#barge.close();
        this.#again(true);
      }
    }
    return SILENT;
  }

  #listen(_now: number, window = 0, fresh = true): void {
    const turn = ++this.#turn;
    this.#phase = "asking";
    this.#window = window;
    this.#opened = false;
    this.#cutIn = false;
    this.#heard = false;
    this.#partial = { text: "", since: this.#now, tried: false };
    this.#deps.hearing("");
    const arrive = (opened: Opened) => {
      if (turn !== this.#turn || this.#phase !== "asking") {
        if (typeof opened === "object") void opened.close();
        return;
      }
      // A follow-up window that cannot hear ends without a word.
      if (window > 0 && (typeof opened !== "object" || !opened.words)) {
        if (typeof opened === "object") void opened.close();
        this.#lapse();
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
      this.#opened = true;
      this.#since = this.#now;
      this.#lastLoud = this.#now;
      this.#ear = opened;
      this.#deps.setState("listening");
      if (fresh) this.#deps.woke?.();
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
    const waited = now - this.#since;
    const ended =
      (this.#heard && now - this.#lastLoud > END_SILENCE_MS) ||
      (!this.#heard && waited > (this.#window || NO_SPEECH_MS)) ||
      waited > this.#window + MAX_LISTEN_MS;
    if (ended && this.#window > 0 && !this.#heard) {
      this.#lapse();
      return SILENT;
    }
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
        this.#again(!made.ends);
      },
      () => {},
    );
  }

  #show(made: HandsFreeHeard): void {
    if (made.line && made.mark) this.#deps.shown?.(made.line, made.mark);
  }

  /**
   * Hands-free, a line ended: where the end of a line opens her ear she listens for the next one;
   * where her name does, a line that `ran` opens the follow-up window.
   */
  #again(ran = false): void {
    if (this.#phase !== "off" || !this.#deps.handsFree?.()) return;
    const again = this.#deps.listensAgain?.() !== false;
    const window = again ? 0 : Math.max(0, this.#deps.followUp?.() ?? 0) * 1000;
    if (!again && (!ran || !this.#opened || window <= 0)) return;
    this.#deps.setState("idle");
    this.#listen(this.#now, window, false);
  }

  /** A follow-up window passed in silence, or cannot hear: she stops listening without a word. */
  #lapse(): void {
    this.#stop();
    this.#deps.hearing("");
    this.#deps.setState("idle");
  }

  #think(now: number): void {
    const turn = this.#turn;
    const ear = this.#ear;
    const cutIn = this.#cutIn;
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
          // A question back is said aloud; her ear opens for the answer after it (ADR 0660).
          if (made.say) return void (this.#reply = { text: made.say });
          this.#phase = "off";
          return this.#again(made.heard === "shown" && !made.ends);
        }
        said = made.text ?? text;
      }
      if (!said && cutIn) {
        this.#lapse();
        return;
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
      this.#again(true);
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
    if (speech) this.#barge.listen(speech, (ear) => this.#cut(turn, ear));
  }

  /** The person cut in over her (ADR 0610): what they say next is the next line, on that ear. */
  #cut(turn: number, ear: Ear): void {
    if (turn !== this.#turn || this.#phase !== "speaking") {
      void ear.close().catch(() => {});
      return;
    }
    this.#deps.hush();
    this.#phase = "listening";
    this.#window = 0;
    this.#cutIn = true;
    this.#heard = true;
    this.#since = this.#lastLoud = this.#now;
    this.#ear = ear;
    this.#deps.setState("listening");
  }

  #stop(): void {
    this.#opening?.abort();
    this.#barge.close();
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
