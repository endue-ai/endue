/** The sentences for each kind of failure, in the desk's languages. */
import type { IconName } from "../icons";
import * as catalogs from "./catalogs";
import { BRIDGE, type FailureKind, failureKind } from "./kind";

type Catalog = typeof catalogs.en;
const WORDS: Record<string, Catalog> = catalogs;

/** Why something failed and what to do about it, as a person says it. */
export interface FailureWords {
  kind: FailureKind;
  /** Why: "The disk is full." */
  cause: string;
  /** What to do, starting with a verb; "" when there is nothing to do. */
  fix: string;
  /** What the panel looks like: `attention` when it goes on once the person does something. */
  tone: "danger" | "attention";
  icon: IconName;
}

/** What waits on the person is no fault: its own colour, and a lock. */
const WAITS: ReadonlySet<FailureKind> = new Set(["denied", "signedOut"]);

/** The panel's own words (`details`, `copy` …) in `language`, English for one it does not speak. */
export const panelWords = (language: string): Catalog =>
  WORDS[language.toLowerCase().split("-")[0] ?? ""] ?? catalogs.en;

/** Why `error` happened and what to do, in `language` (`en`, `ko-KR` …). */
export function failureWords(error: unknown, language = "en"): FailureWords {
  const kind = failureKind(error);
  const words = panelWords(language);
  const waits = WAITS.has(kind);
  return {
    kind,
    cause: words[`${kind}.cause`],
    fix: words[`${kind}.fix`],
    tone: waits ? "attention" : "danger",
    icon: waits ? "lock" : "alert",
  };
}

/** Ends a sentence before the next one starts. Chinese and Japanese leave no space after it. */
const END = /[.!?](?=\s)|[。！？]/;
/** The desk's own sentences also read "what happened: what to do". */
const COLON = /:\s|：/;
/** The first letter of a word. An address, a path or a file's name stays as it is written. */
const WORD = /^\p{Ll}(?=[\p{L}'’-]*(?:[\s,;]|[.!?…](?:\s|$)|$))/u;

/**
 * A failure said in one text as the panel's parts: its first sentence is what happened, the rest
 * why or what to do. A name or a code before a colon ("fatal: …") is no sentence, so it stays. The
 * error's `own` words inside it ("The list could not be read: spawn ENOENT") are taken out: they are
 * for Details. A text that is nothing else keeps them.
 */
export function failureParts(text: string, own = ""): { title: string; rest: string } {
  const said = without(text, own);
  const ends = [END, COLON].map((at) => at.exec(said)).filter((found) => found !== null);
  const at = ends.sort((a, b) => a.index - b.index).find((found) => sentence(said, found.index));
  if (!at) return { title: said.replace(/\s*[.。:：]$/, ""), rest: "" };
  const mark = at[0].trim();
  const title = said.slice(0, at.index).trimEnd() + (/[!?！？]/.test(mark) ? mark : "");
  const rest = said.slice(at.index + at[0].length).trim();
  return { title, rest: rest.replace(WORD, (word) => word.toLocaleUpperCase()) };
}

/** Wide characters: a sentence that ends in one takes the full stop of Chinese and Japanese. */
const WIDE_END = /[\u3000-\u30ff\u4e00-\u9fff]$/u;

/** `text` as a sentence that has ended, for the next one to follow. */
export function ended(text: string): string {
  const said = text.trimEnd();
  if (/[.!?:…。！？：]$/u.test(said)) return said;
  return said + (WIDE_END.test(said) ? "。" : ".");
}

/** `text` without the error's own words, and without what stood around them. */
function without(text: string, own: string): string {
  const said = text.trim();
  const words = [own, own.replace(BRIDGE, "")]
    .map((one) => one.trim().replace(/[.。]$/, ""))
    .find((one) => one !== "" && said.includes(one));
  if (words === undefined || said.length - words.length < 6) return said;
  return said
    .replace(words, "")
    .replace(/\s*\(\s*\)|["“«„]\s*["”»“]/g, "")
    .replace(/([:：])\s*[.。]/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s*[:：]\s*$/, "")
    .trim();
}

/** Whether what stands before `end` says something by itself: three words, or six wide characters. */
function sentence(text: string, end: number): boolean {
  const head = text.slice(0, end);
  const wide = head.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0;
  return wide >= 6 || head.trim().split(/\s+/).length >= 3;
}
