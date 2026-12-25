/**
 * Her answer picked up after a cut-in (JV-02c, ADR 0612). "계속해" / "go on", as the next line
 * after the person cut in over her, says the rest of her answer from the start of the sentence she
 * was in; "다시 말해" / "say that again" says her last answer whole. Neither asks the brain. Any
 * other line, a stop or a halt uses up what "go on" would resume, and "계속해" then goes to her as
 * any line. The words are the grammar's `GoOn` and `SayAgain` rules (desk-spoken, which a test
 * holds these to); while everything is halted the grammar reads the go-on words as "resume
 * everything" before a line reaches her.
 */
import type { Language } from "@endue-ai/bridge";
import type { Reply } from "./talk-types";

/** What she was saying when she was cut: the answer so far, and its words from her sentence on. */
export interface Where {
  turn: number;
  text: string;
  from: string;
}

export const GO_ON: Readonly<Record<Language, readonly string[]>> = {
  ko: ["계속해", "계속 말해", "이어서 말해", "이어서 해"],
  en: ["go on", "carry on", "continue", "keep going"],
  ja: ["続けて", "続きを話して"],
  zh: ["接着说", "继续说"],
  fr: ["continue", "continuez", "vas-y continue"],
  de: ["mach weiter", "weiter", "red weiter"],
};

export const SAY_AGAIN: Readonly<Record<Language, readonly string[]>> = {
  ko: ["다시 말해", "한 번 더 말해", "방금 뭐라고 했어"],
  en: ["say that again", "say it again", "repeat that", "come again"],
  ja: ["もう一度言って", "もう一回言って"],
  zh: ["再说一遍", "再说一次"],
  fr: ["répète", "répétez", "redis-le"],
  de: ["sag das noch mal", "sag es noch mal", "wiederhole das"],
};

/** The request words a line may end with ("다시 말해 줘", "go on please"), as the grammar softens. */
const PLEASE = /(줘|줄래|주세요|봐|요|please|ください|吧|s'il te plaît|stp|bitte)$/u;

const plain = (line: string) =>
  line
    .toLowerCase()
    .replace(/[.,!?~…。！？、，"'“”‘’«»]/gu, " ")
    .replace(/\s+/gu, "")
    .replace(PLEASE, "");

const sets = (lists: Readonly<Record<Language, readonly string[]>>) =>
  Object.fromEntries(
    Object.entries(lists).map(([lang, words]) => [lang, new Set(words.map(plain))]),
  ) as Record<Language, Set<string>>;
const GO_ONS = sets(GO_ON);
const SAY_AGAINS = sets(SAY_AGAIN);

/** Whether `line` asks her to go on. */
export function goesOn(line: string, lang: Language): boolean {
  return GO_ONS[lang].has(plain(line));
}

/** Whether `line` asks her to say it again. */
export function saysAgain(line: string, lang: Language): boolean {
  return SAY_AGAINS[lang].has(plain(line));
}

/** What "go on" and "say that again" pick up. */
export class Again {
  /** Her last answer, as far as it came in. */
  #last = "";
  /** Where the person cut in over her, until the next line. */
  #cut: Where | undefined;

  /** Her answer of turn `turn` came in whole; `said`, it is said now. A cut one's text grows. */
  answer(turn: number, text: string, said: boolean): void {
    if (!text.trim()) return;
    if (this.#cut?.turn === turn) this.#cut = { ...this.#cut, text };
    if (said || this.#cut?.turn === turn) this.#last = text.trim();
  }

  /** The person cut in over her `where` she was. */
  cut(where: Where | undefined): void {
    this.#cut = where;
    if (where?.text.trim()) this.#last = where.text.trim();
  }

  /** A stop or a halt: nothing to go on with. */
  drop(): void {
    this.#cut = undefined;
  }

  /** What answers `line` without the brain, or null. Every line uses up what "go on" resumes. */
  take(line: string, lang: Language): Reply | null {
    const cut = this.#cut;
    this.#cut = undefined;
    if (goesOn(line, lang)) {
      if (!cut) return null;
      const at = cut.text.indexOf(cut.from);
      const rest = (at >= 0 ? cut.text.slice(at) : cut.from).trim();
      return rest ? { text: rest } : null;
    }
    if (saysAgain(line, lang) && this.#last) return { text: this.#last };
    return null;
  }
}
