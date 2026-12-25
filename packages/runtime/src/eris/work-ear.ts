/**
 * Her ear while she works (JV-02c, ADR 0612, ADR 0770). While a turn of hers runs (her spoken turn
 * thinking, or a typed turn on her card while Listening is on and the person is here), a plain
 * on-device capture listens. A cut-in word (`cut-words.ts`) among the first three words of a
 * sentence, over a near voice, stops the turn in the frame it is heard, and the ear goes to her
 * spoken turn past the cut-in, so what the person says next is her next line. Any other sentence
 * over a near voice, with Listening on, is a line to her too (an aside, ADR 0770): the work goes on,
 * its answer comes later, and her spoken turn takes the ear from where that sentence began, so
 * "1번 어디까지?" goes to that task and anything else is a new one. Words heard while a line of hers
 * sounds do not count, whoever said it: her ack, and every line she says first through the desk
 * (`sounding.ts`, ADR 0853), such as what she can do here. Her voice's own ear (`barge.ts`) hears
 * over her answers. The ear holds no echo canceller, which her voice's ear needs the moment she
 * speaks.
 */
import { type Language, spokenLanguage } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { past } from "./barge";
import { erisText } from "./copy";
import { cutIn, FIRST_WORDS, wordsOf } from "./cut-words";
import { captureEar } from "./ear-capture";
import { haltIntent, stopWord } from "./halt-intent";
import { handsOff } from "./hands-off";
import { VOICE_TAIL_MS } from "./sounding";
import type { Talk } from "./talk";
import type { Ear } from "./talk-types";
import { taskIntent } from "./task-intent";
import { isOpen } from "./tasks";
import type { Turns } from "./turn";

/** Quiet this long starts a new sentence, whose first words may cut her. */
export const SENTENCE_PAUSE_MS = 800;
/** The voice was near within this long of the words that cut her, as the core counts it. */
export const NEAR_MS = 1000;
export { VOICE_TAIL_MS };

/** Mean band energy above this is the person's voice near the microphone. */
const NEAR_LEVEL = 0.1;
/** An aside has at least this many words (ADR 0770)… */
export const ASIDE_WORDS = 2;
/** …and, short of `FIRST_WORDS`, words that stood this long, so a cut-in still has its place. */
export const ASIDE_HOLD_MS = 400;

/** Whether she works: `off`, no turn of hers runs (or the ear may not open); `voiced`, a line of hers sounds. */
export type Work = "off" | "working" | "voiced";

export interface Cut {
  /** The ear past the cut-in: what the person says next. */
  ear: Ear;
  /** The words up to and with the cut-in; for an aside, the words before its sentence. */
  heard: string;
  /** A line to her, not a cut-in: the work goes on (ADR 0770). */
  aside?: true;
  /** The full current sentence when the interim cut word might acquire a target. */
  sentence?: Ear;
}

export class WorkEar {
  readonly #open: (lang: Language) => Promise<Ear | null>;
  readonly #lang: () => Language;
  /** Whether a sentence that is no cut-in may be a line to her. */
  readonly #asides: () => boolean;
  #ear: Ear | undefined;
  /** Bumped by every open and close, so an ear that opens late is closed. */
  #gen = 0;
  #opening = false;
  /** This run of work was cut: no ear opens again until it is over. */
  #spent = false;
  #lastLoud = Number.NEGATIVE_INFINITY;
  #voicedUntil = Number.NEGATIVE_INFINITY;
  /** Where the sentence being said begins, in words. */
  #from = 0;
  /** How many words the sentence has, and since when. */
  #stood = { count: 0, at: 0 };

  constructor(
    open: (lang: Language) => Promise<Ear | null>,
    lang: () => Language,
    asides: () => boolean = () => false,
  ) {
    this.#open = open;
    this.#lang = lang;
    this.#asides = asides;
  }

  /**
   * Once per frame. Returns the cut once the person cut in, and the caller stops the turn; or the
   * aside once they said something else to her, and the turn goes on.
   */
  update(now: number, work: Work): Cut | null {
    if (work === "off") {
      this.#spent = false;
      this.close();
      return null;
    }
    if (this.#spent) return null;
    const ear = this.#ear;
    if (!ear) {
      if (!this.#opening) this.#start();
      return null;
    }
    const bands = ear.bands(now);
    const words = wordsOf(ear.interim());
    this.#from = Math.min(this.#from, words.length);
    if (work === "voiced") this.#voicedUntil = now + VOICE_TAIL_MS;
    if (now < this.#voicedUntil) {
      this.#from = words.length;
      return null;
    }
    if (bands.reduce((a, v) => a + v, 0) / Math.max(1, bands.length) > NEAR_LEVEL) {
      if (now - this.#lastLoud > SENTENCE_PAUSE_MS) this.#from = words.length;
      this.#lastLoud = now;
    }
    if (now - this.#lastLoud > NEAR_MS) return null;
    const said = words.length - this.#from;
    if (said !== this.#stood.count) this.#stood = { count: said, at: now };
    const end = cutIn(this.#lang(), words.slice(this.#from));
    // Preserve the original transcript, including a part number's hyphen. A partial
    // "stop" or "아니" can still acquire a target in the final recognition.
    const before = words.slice(0, this.#from).join(" ");
    const sentence = words.slice(this.#from).join(" ");
    // "그만", "취소" or "됐어" said alone stops everything (ADR 0886): her spoken turn gets the
    // whole line and reads it once it ends, so a sentence that only begins with one is a line.
    // A cut-in word goes at once; any other stands a moment, as a short aside does. "Don't take my
    // mouse" is heard the same way, with asides off too (ADR 1015).
    const stops = stopWord(sentence) || handsOff(sentence);
    if (stops && (end !== null || now - this.#stood.at >= ASIDE_HOLD_MS))
      return { ...this.#take(ear, before), aside: true };
    if (
      end !== null &&
      ((!/^(?:잠깐|잠시만|아니)(?:만)?\s/u.test(sentence) && taskIntent(sentence)) ||
        haltIntent(sentence) ||
        /[0-9]|코덱스|클로드|codex|claude/iu.test(sentence))
    )
      return { ...this.#take(ear, before), aside: true };
    if (end !== null)
      return {
        ...this.#take(ear, words.slice(0, this.#from + end).join(" ")),
        sentence: past(ear, before),
      };
    if (said < ASIDE_WORDS || !this.#asides()) return null;
    if (said < FIRST_WORDS && now - this.#stood.at < ASIDE_HOLD_MS) return null;
    return { ...this.#take(ear, words.slice(0, this.#from).join(" ")), aside: true };
  }

  /** The ear goes with what was heard: none opens again until this run of work is over. */
  #take(ear: Ear, heard: string): Cut {
    this.#ear = undefined;
    this.#gen++;
    this.#spent = true;
    return { ear: past(ear, heard), heard };
  }

  /** The work is over, or the desk closes: the ear closes. */
  close(): void {
    this.#gen++;
    this.#opening = false;
    void this.#ear?.close().catch(() => {});
    this.#ear = undefined;
    this.#from = 0;
    this.#stood = { count: 0, at: 0 };
    this.#lastLoud = Number.NEGATIVE_INFINITY;
  }

  #start(): void {
    const gen = ++this.#gen;
    this.#opening = true;
    const arrive = (ear: Ear | null) => {
      if (gen !== this.#gen) {
        void ear?.close().catch(() => {});
        return;
      }
      this.#opening = false;
      this.#ear = ear ?? undefined;
      this.#from = 0;
      // No ear: nothing more until this run of work is over.
      if (!ear) this.#spent = true;
    };
    void this.#open(this.#lang()).then(arrive, () => arrive(null));
  }
}

/** A plain on-device capture that turns speech into words, in `lang`. */
export async function workEar(
  audio: ShellBridge["audio"] | undefined,
  lang: Language,
): Promise<Ear | null> {
  if (!audio?.capture) return null;
  const ear = await captureEar(audio.capture, spokenLanguage(lang)).catch(() => null);
  return ear && typeof ear === "object" && ear.words ? ear : null;
}

type Her = Pick<Talk, "phase" | "voiced" | "cutIn">;

/** Whether she may hear the person with no name or click: Listening is on, and her ear may open. */
export function mayListen(ctx: Pick<ShellCtx, "store" | "attention">): boolean {
  const s = ctx.store.get();
  const mode = s.modes.find((m) => m.manifest.id === s.modeId) ?? s.modes[0];
  return (
    s.listening &&
    (mode?.eris.scope.mic ?? "wake-word") !== "off" &&
    ctx.attention?.now().listen !== false
  );
}

/**
 * Whether she works now, and may listen while she does; `sounding`, whether a line of hers sounds
 * through the desk, said in this turn or not.
 */
export function workOf(
  ctx: Pick<ShellCtx, "store" | "attention">,
  talk: Her,
  turns: Pick<Turns, "card">,
  sounding?: () => boolean,
): Work {
  const voiced = talk.voiced || sounding?.() ? "voiced" : "working";
  if (talk.phase === "thinking") return voiced;
  if (talk.phase !== "off" || (!turns.card.running() && !ctx.store.get().erisTasks?.some(isOpen)))
    return "off";
  return mayListen(ctx) ? voiced : "off";
}

/** What she shows as she takes an aside: she listens, and the open work goes on (ADR 0770). */
export function asideLine(ctx: Pick<ShellCtx, "store">): string {
  const s = ctx.store.get();
  const open = [...new Set((s.erisTasks ?? []).filter(isOpen).map((t) => t.n))];
  if (open.length === 0) return erisText(s.lang, "aside.listeningPlain");
  return erisText(s.lang, "aside.listening", { n: open.sort((a, b) => a - b).join(", ") });
}

/**
 * The person cut in while she worked: the turn stops, and her spoken turn takes the ear. An aside
 * stops nothing: her spoken turn takes the ear, and `show` gets `asideLine`.
 */
export function cutWork(
  ctx: Pick<ShellCtx, "store">,
  talk: Her,
  turns: Pick<Turns, "card" | "stop">,
  cut: Cut,
  show?: (line: string) => void,
): void {
  const open = ctx.store.get().erisTasks?.filter(isOpen) ?? [];
  const choose = cut.sentence && (open.length > 1 || open.some((t) => t.batches?.length));
  if (cut.aside || choose) {
    show?.(asideLine(ctx));
    talk.cutIn(choose && cut.sentence ? cut.sentence : cut.ear, "", true);
    return;
  }
  const lang = ctx.store.get().lang;
  const what = turns.card.at();
  const line = what ? erisText(lang, "cut.stopped", { what }) : erisText(lang, "cut.stoppedPlain");
  turns.stop();
  talk.cutIn(cut.ear, line);
}
