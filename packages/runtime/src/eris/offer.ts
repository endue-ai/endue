/**
 * What Eris offers to do, answered in words (ADR 0625): one offer waits at a time, a short while.
 * The next line the person types or says is read first as an answer to it: yes takes the step, no
 * lets it go, later brings it back after a while; any other line goes on to Eris as before, and the
 * offer stays until it lapses. JV-17 (issue 1288) answers approvals the same way and may take this over.
 * A follower (ADR 0629) reads the line first for a short while after something she said, so "이런
 * 건 말하지 마" right after an item is about that item.
 */
import type { Language } from "@endue-ai/bridge";
import type { Store } from "../shell/state";
import { erisText } from "./copy";

export type Answer = "yes" | "no" | "later";

/** How long an offer waits for its answer. */
export const OFFER_MS = 2 * 60_000;

export interface Offer {
  /** What the offer is about: a newer offer about the same thing replaces it. */
  id: string;
  /** Wall-clock ms after which a yes is no longer its answer. */
  until: number;
  /** Lines this offer also hears as yes, by how they start ("이어서", "continue"). */
  words?: readonly string[];
  yes(): Promise<unknown> | unknown;
  no?(): void;
  later?(): void;
}

/** Reads the line before yes or no, until it lapses: what she says back, or undefined. */
export interface Follower {
  until: number;
  take(line: string): Promise<string> | string | undefined;
}

/** Longer lines are what the person wants said, not an answer. */
const MAX_CHARS = 24;
const MAX_WORDS = 4;
/** Chinese and Japanese are read by how a line starts, so only very short lines count. */
const MAX_CJK = 8;

// A line starting with one of these phrases (in the desk's languages, spaces taken out for Korean).
const LATER_PHRASES = [
  "나중에",
  "이따",
  "이따가",
  "조금있다",
  "조금있다가",
  "좀있다",
  "있다가",
  "later",
  "notnow",
  "remindmelater",
  "inabit",
  "plustard",
  "pasmaintenant",
  "später",
  "nichtjetzt",
];
const NO_PHRASES = ["nevermind", "nothanks", "don't", "donot", "안돼", "하지마", "laissetomber"];
const YES_PHRASES = ["doit", "goahead", "openit", "machdas", "vas-y"];
// A line whose first word is one of these.
const NO_WORDS = new Set([
  "아니",
  "아니야",
  "아니요",
  "아뇨",
  "괜찮아",
  "괜찮아요",
  "됐어",
  "됐어요",
  "싫어",
  "놔둬",
  "그만",
  "패스",
  "no",
  "nope",
  "nah",
  "skip",
  "cancel",
  "non",
  "annule",
  "nein",
  "nicht",
  "lass",
  "abbrechen",
]);
const YES_WORDS = new Set([
  "응",
  "어",
  "네",
  "넵",
  "예",
  "웅",
  "ㅇㅇ",
  "그래",
  "그래요",
  "좋아",
  "좋아요",
  "좋지",
  "오케이",
  "열어",
  "열어줘",
  "열어줘요",
  "열어봐",
  "해줘",
  "해줘요",
  "부탁해",
  "부탁해요",
  "그렇게",
  "yes",
  "yeah",
  "yep",
  "yup",
  "sure",
  "ok",
  "okay",
  "please",
  "oui",
  "ouais",
  "d'accord",
  "ja",
  "gerne",
  "bitte",
  "klar",
]);
// Chinese and Japanese, by how the line starts.
const CJK_LATER = /^(後で|あとで|また後で|等会|等一下|稍后|回头|以后再说)/u;
const CJK_NO = /^(いいえ|いや|大丈夫|結構|やめて|不|别|算了|没事)/u;
const CJK_YES = /^(はい|うん|ええ|お願い|どうぞ|開いて|好|是的|行|可以|嗯|对|打开)/u;
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/u;

/** `line` as one of `words` starts, for an offer's own yes: short, without case or punctuation. */
export function saysOneOf(line: string, words: readonly string[]): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[.,!?~…。！？、，"'“”‘’«»]/gu, "")
      .replace(/\s+/gu, "");
  const said = plain(line);
  if (!said || said.length > MAX_CHARS) return false;
  return words.some((word) => {
    const start = plain(word);
    return start.length > 0 && said.startsWith(start);
  });
}

/** A short line read as an answer: yes, no or later; anything else is not one. */
export function answerOf(line: string): Answer | undefined {
  const text = line
    .toLowerCase()
    .replace(/[’`]/gu, "'")
    .replace(/[.,!?~…。！？、，]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!text || text.length > MAX_CHARS) return undefined;
  const words = text.split(" ");
  if (words.length > MAX_WORDS) return undefined;
  if (CJK.test(text)) {
    if (text.length > MAX_CJK) return undefined;
    if (CJK_LATER.test(text)) return "later";
    if (CJK_NO.test(text)) return "no";
    if (CJK_YES.test(text)) return "yes";
    return undefined;
  }
  const joined = words.join("");
  if (LATER_PHRASES.some((p) => joined.startsWith(p))) return "later";
  if (NO_PHRASES.some((p) => joined.startsWith(p)) || NO_WORDS.has(words[0] ?? "")) return "no";
  if (YES_PHRASES.some((p) => joined.startsWith(p)) || YES_WORDS.has(words[0] ?? "")) return "yes";
  return undefined;
}

export class Offers {
  #offer: Offer | undefined;
  #follower: Follower | undefined;

  /** Read the next lines first, in place of the follower before, until it lapses. */
  follow(follower: Follower): void {
    this.#follower = follower;
  }

  /** What the follower that waits at `now` says back to `line`; it goes once it takes one. */
  followed(line: string, now: number): Promise<string> | string | undefined {
    const follower = this.#follower;
    if (!follower) return undefined;
    if (follower.until <= now) {
      this.#follower = undefined;
      return undefined;
    }
    const back = follower.take(line);
    if (back !== undefined) this.#follower = undefined;
    return back;
  }

  /** Put an offer in front of the person, in place of the one before. */
  ask(offer: Offer): void {
    this.#offer = offer;
  }

  /** Whether an offer or a follower was put and not yet answered or dropped (it may have lapsed). */
  waiting(): boolean {
    return this.#offer !== undefined || this.#follower !== undefined;
  }

  /** The offer that waits at `now`, if one does. */
  pending(now: number): Offer | undefined {
    if (this.#offer && this.#offer.until <= now) this.#offer = undefined;
    return this.#offer;
  }

  /** Drop the offer about `id` (or any), without an answer. */
  drop(id?: string): void {
    if (!id || this.#offer?.id === id) this.#offer = undefined;
  }

  /** Read `line` as the answer to the offer that waits: what it was, or undefined when not one. */
  take(line: string, now: number): { answer: Answer; offer: Offer } | undefined {
    const offer = this.pending(now);
    if (!offer) return undefined;
    const answer =
      answerOf(line) ?? (offer.words && saysOneOf(line, offer.words) ? "yes" : undefined);
    if (!answer) return undefined;
    this.#offer = undefined;
    return { answer, offer };
  }
}

const offers = new WeakMap<Store, Offers>();

/** The desk's offers, by its store. */
export function offersFor(store: Store): Offers {
  let list = offers.get(store);
  if (!list) {
    list = new Offers();
    offers.set(store, list);
  }
  return list;
}

/**
 * Read a line the person typed or said as the answer to her offer: what she says back once its
 * step is taken, or undefined, at once, when no offer waits or the line is not an answer and goes
 * on to Eris.
 */
export function answerOffer(
  ctx: { store: Store; wall(): number },
  line: string,
): Promise<string> | undefined {
  const offers = offersFor(ctx.store);
  if (!offers.waiting()) return undefined;
  const followed = offers.followed(line, ctx.wall());
  if (followed !== undefined) return Promise.resolve(followed);
  const taken = offers.take(line, ctx.wall());
  if (!taken) return undefined;
  const lang: Language = ctx.store.get().lang;
  const { answer, offer } = taken;
  const back = erisText(
    lang,
    answer === "yes" ? "offer.yes" : answer === "no" ? "offer.no" : "offer.later",
  );
  if (answer === "no") offer.no?.();
  else if (answer === "later") offer.later?.();
  else
    return Promise.resolve()
      .then(() => offer.yes())
      .then(
        () => back,
        () => back,
      );
  return Promise.resolve(back);
}
