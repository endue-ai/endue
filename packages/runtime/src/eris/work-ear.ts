/**
 * Cutting in while she works (JV-02c, ADR 0612). While a turn of hers runs (her spoken turn
 * thinking, or a typed turn on her card while Listening is on and the person is here), a plain
 * on-device capture listens for the cut-in words (`cut-words.ts`): one among the first three words
 * of a sentence, over a near voice, stops the turn in the frame it is heard, and the ear goes to her
 * spoken turn past the cut-in, so what the person says next is her next line. Words heard while a
 * line of hers sounds (an ack) do not count: her voice's own ear (`barge.ts`) hears over those.
 * The ear holds no echo canceller, which her voice's ear needs the moment she speaks.
 */
import { type Language, spokenLanguage } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { past } from "./barge";
import { erisText } from "./copy";
import { cutIn, wordsOf } from "./cut-words";
import { captureEar } from "./ear-capture";
import type { Talk } from "./talk";
import type { Ear } from "./talk-types";
import type { Turns } from "./turn";

/** Quiet this long starts a new sentence, whose first words may cut her. */
export const SENTENCE_PAUSE_MS = 800;
/** The voice was near within this long of the words that cut her, as the core counts it. */
export const NEAR_MS = 1000;
/** Words recognised this long after her own line ended may still be hers. */
export const VOICE_TAIL_MS = 500;
/** Mean band energy above this is the person's voice near the microphone. */
const NEAR_LEVEL = 0.1;

/** Whether she works: `off`, no turn of hers runs (or the ear may not open); `voiced`, a line of hers sounds. */
export type Work = "off" | "working" | "voiced";

export interface Cut {
  /** The ear past the cut-in: what the person says next. */
  ear: Ear;
  /** The words up to and with the cut-in. */
  heard: string;
}

export class WorkEar {
  readonly #open: (lang: Language) => Promise<Ear | null>;
  readonly #lang: () => Language;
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

  constructor(open: (lang: Language) => Promise<Ear | null>, lang: () => Language) {
    this.#open = open;
    this.#lang = lang;
  }

  /** Once per frame. Returns the cut once the person cut in; the caller stops the turn. */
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
    const end = cutIn(this.#lang(), words.slice(this.#from));
    if (end === null) return null;
    const heard = words.slice(0, this.#from + end).join(" ");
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

/** Whether she works now, and may listen while she does. */
export function workOf(
  ctx: Pick<ShellCtx, "store" | "attention">,
  talk: Her,
  turns: Pick<Turns, "card">,
): Work {
  const voiced = talk.voiced ? "voiced" : "working";
  if (talk.phase === "thinking") return voiced;
  if (talk.phase !== "off" || !turns.card.running()) return "off";
  const s = ctx.store.get();
  const mode = s.modes.find((m) => m.manifest.id === s.modeId) ?? s.modes[0];
  const mayListen =
    s.listening &&
    (mode?.eris.scope.mic ?? "wake-word") !== "off" &&
    ctx.attention?.now().listen !== false;
  return mayListen ? voiced : "off";
}

/** The person cut in while she worked: the turn stops, and her spoken turn takes the ear. */
export function cutWork(
  ctx: Pick<ShellCtx, "store">,
  talk: Her,
  turns: Pick<Turns, "card" | "stop">,
  cut: Cut,
): void {
  const lang = ctx.store.get().lang;
  const what = turns.card.at();
  const line = what ? erisText(lang, "cut.stopped", { what }) : erisText(lang, "cut.stoppedPlain");
  turns.stop();
  talk.cutIn(cut.ear, line);
}
