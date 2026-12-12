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
 * word. A line ends by what was heard (`endpoint.ts`, ADR 0611): a complete one after a short
 * pause, an unfinished one after a longer one. Her answer is spoken by `talk-speak.ts` (ADR 0611),
 * and the person may cut in over her (ADR 0610) or while she works (`cutIn`, ADR 0612). Time comes
 * in through `toggle(now)` and `update(now)`, so tests drive it frame by frame. A question back from
 * hands-free use (`say`) is said at once as her reply, and the answer is the next line.
 */
import { LANGUAGES, type Language, spokenLanguage } from "@endue-ai/bridge";
import type { Bands } from "../bridge/types";
import { erisText } from "./copy";
import { endSilence } from "./endpoint";
import { Speaker } from "./talk-speak";
import type { Ear, HandsFreeHeard, Opened, Reply, TalkDeps } from "./talk-types";

/** `asking`: the microphone question is open, and she does not listen yet. */
export type TalkPhase = "off" | "asking" | "listening" | "thinking" | "speaking";
/** A language she hears and speaks: every one of the desk's (ADR 0458, ADR 0493). */
export type TalkLang = Language;

export type { Ear, HandsFree, HandsFreeHeard, Opened, Reply, Speech, TalkDeps } from "./talk-types";

/** Mean band energy above this is speech. */
export const SPEECH_LEVEL = 0.1;
/** Nothing heard for this long ends listening. */
export const NO_SPEECH_MS = 8000;
/** A guard, not a limit on a line: a long dictated line runs on until its pause (ADR 0611). */
export const MAX_LISTEN_MS = 180_000;
/** Hands-free: words that stood unchanged this long are tried as a command before the line ends. */
export const HOLD_MS = 350;
/** Thinking shows at least this long, so the change reads even when the answer is instant. */
export const MIN_THINK_MS = 300;
export { SPEECH_GRACE_MS } from "./talk-speak";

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
  /** The last frame heard as speech: where the person's line ended, once it ends. */
  #lastLoud = 0;
  #opening?: AbortController;
  /** Hands-free: the words so far, since when they stand, and whether they were tried. */
  #partial = { text: "", since: 0, tried: false };
  /** This listen is a follow-up window: how long it waits for a first word (ms); 0 when not. */
  #window = 0;
  /** Her ear opened this turn, so a follow-up window may open after it. */
  #opened = false;
  /** This listen follows a cut-in: silence after it ends the turn without a word, or `#stopped`. */
  #cutIn = false;
  /** The work a cut-in stopped, said once nothing follows the cut-in (ADR 0612). */
  #stopped: string | undefined;
  readonly #speaker: Speaker;

  constructor(deps: TalkDeps) {
    this.#deps = deps;
    this.#speaker = new Speaker(deps, (ear) => this.#cut(ear));
  }

  get phase(): TalkPhase {
    return this.#phase;
  }

  /** Whether a line of hers sounds: her ack or her answer. */
  get voiced(): boolean {
    return this.#speaker.voiced;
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
      this.#think(now, now);
      return;
    }
    this.#stop();
    this.#listen(now);
  }

  /** Escape, or the user talking over her: end the turn where it is. */
  cancel(): void {
    this.#speaker.drop();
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
    if (this.#phase !== "thinking" && this.#phase !== "speaking") return SILENT;
    const spoken = this.#speaker.update(now, now >= this.#since + MIN_THINK_MS);
    if (spoken === "speaking") this.#phase = "speaking";
    if (spoken === "failed") this.#fail();
    if (spoken === "said") {
      this.#phase = "off";
      this.#again(true);
    }
    return SILENT;
  }

  #listen(_now: number, window = 0, fresh = true): void {
    const turn = ++this.#turn;
    this.#phase = "asking";
    this.#window = window;
    this.#opened = false;
    this.#cutIn = false;
    this.#stopped = undefined;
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
    const pause = endSilence(this.#ear.interim(), this.#deps.lang());
    const ended =
      (this.#heard && now - this.#lastLoud > pause) ||
      (!this.#heard && waited > (this.#window || NO_SPEECH_MS)) ||
      waited > this.#window + MAX_LISTEN_MS;
    if (ended && this.#window > 0 && !this.#heard) {
      this.#lapse();
      return SILENT;
    }
    if (ended) this.#think(now, this.#heard ? this.#lastLoud : now);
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

  /** The line ended at `end` (the person's last word, or the click): she thinks from `now`. */
  #think(now: number, end: number): void {
    const turn = this.#turn;
    const ear = this.#ear;
    const cutIn = this.#cutIn;
    const stopped = this.#stopped;
    this.#ear = undefined;
    this.#phase = "thinking";
    this.#since = now;
    this.#deps.setState("thinking");
    const lang = this.#deps.lang();
    const said = this.#speaker.begin(end, now, lang);
    void (async () => {
      const text = ((await ear?.close().catch(() => "")) ?? "").trim();
      if (turn !== this.#turn) return;
      // The final words stay under her as the turn's first line.
      this.#deps.hearing(text, true);
      const free = this.#deps.handsFree?.();
      let line = text;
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
          // A question back is said aloud at once; her ear opens for the answer after (ADR 0696).
          if (made.say) return this.#speak({ text: made.say });
          this.#speaker.stop();
          this.#phase = "off";
          return this.#again(made.heard === "shown" && !made.ends);
        }
        line = made.text ?? text;
      }
      if (!line && cutIn) {
        if (stopped) this.#speak({ text: stopped });
        else this.#lapse();
        return;
      }
      // "계속해" after a cut-in, or "다시 말해": her answer, with no brain (ADR 0612).
      if (line && this.#speaker.again(said, line)) return;
      if (line) this.#speaker.toBrain(said);
      const reply: Reply = line
        ? await this.#deps
            .answer(line, (soFar) => this.#speaker.soFar(said, soFar))
            .catch((): Reply => ({ text: FAILED_LINES[lang], reason: "failed" }))
        : { text: NOTHING_LINES[lang] };
      if (turn === this.#turn) this.#speaker.answered(said, reply);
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

  /** A line said at once, with no thinking before it. */
  #speak(reply: Reply): void {
    this.#speaker.say(reply, this.#now, this.#deps.lang());
    this.#phase = "speaking";
  }

  /** The turn failed (ADR 0405): its own sentence, and what fixes it, instead of her answer. */
  #fail(): void {
    const reply = this.#speaker.failed;
    if (this.#speaker.speaking) this.#deps.hush();
    this.#speaker.stop();
    this.#phase = "off";
    if (reply?.reason) this.#deps.failed(reply.text, reply.reason);
    this.#again(true);
  }

  /**
   * The person cut in while she worked (ADR 0612): the caller stopped the turn; what they say next
   * is her next line, on `ear`; with nothing after the cut-in she says `stopped`.
   */
  cutIn(ear: Ear, stopped: string): void {
    if (this.#phase !== "off" && this.#phase !== "thinking") {
      void ear.close().catch(() => {});
      return;
    }
    this.#turn++;
    this.#speaker.drop();
    this.#hear(ear);
    this.#stopped = stopped;
  }

  /** The person cut in over her (ADR 0610): what they say next is the next line, on that ear. */
  #cut(ear: Ear): void {
    if (this.#phase !== "speaking") {
      void ear.close().catch(() => {});
      return;
    }
    this.#speaker.cutAt(this.#now);
    this.#deps.hush();
    this.#hear(ear);
  }

  /** Listen on `ear` past a cut-in. */
  #hear(ear: Ear): void {
    this.#speaker.stop();
    this.#phase = "listening";
    this.#window = 0;
    this.#cutIn = true;
    this.#stopped = undefined;
    this.#heard = true;
    this.#since = this.#lastLoud = this.#now;
    this.#ear = ear;
    this.#deps.setState("listening");
  }

  #stop(): void {
    this.#opening?.abort();
    this.#turn++;
    void this.#ear?.close().catch(() => {});
    this.#ear = undefined;
    this.#speaker.stop();
    if (this.#phase === "speaking") this.#deps.hush();
    this.#phase = "off";
  }
}
