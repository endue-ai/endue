/**
 * What Eris tells when the desk starts again (ADR 0812), as words: her card's title and lines, and
 * the one line she says. No DOM and no bridge, so it is tested on its own; `back.ts` gathers the
 * facts and shows them.
 */
import type { Language } from "@endue-ai/bridge";
import type { CutTurn } from "../bridge/types";
import { erisText } from "./copy";

/** What happened while the desk was away, and what comes today. */
export interface BackFacts {
  /** Windows on the desk again, as they were left. */
  windows: number;
  /** Runs that ended after the desk was last seen, newest first. */
  ended: { title: string; failed: boolean }[];
  /** Her turn the stop cut short, not yet told. */
  cut?: CutTurn;
  /** Her delegated tasks the stop interrupted, not yet told. */
  stopped: string[];
  /** Today's next event, when she may read the calendar. */
  next?: { title: string; start: number };
  /** The version the desk runs now, when it is not the one it ran before. */
  updated?: string;
}

export interface BackWords {
  title: string;
  /** Her card's lines, one paragraph each. */
  lines: string[];
  /** The line she says, if any. */
  say?: string;
  /** Whether "continue" has something to pick up. */
  resumable: boolean;
}

/** Each kind of line is cut to this many. */
export const MOST = 3;
/** A task's words are cut to this many characters on her card and in her line. */
const SHORT = 60;
const MINUTE = 60_000;

const short = (text: string) => {
  const one = text.replace(/\s+/gu, " ").trim();
  return one.length > SHORT ? `${one.slice(0, SHORT - 1)}…` : one;
};

const clock = (ms: number, lang: Language) =>
  new Date(ms).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });

/** Her words for `facts` at `now`, or null when nothing but the windows is worth a card. */
export function backWords(lang: Language, facts: BackFacts, now: number): BackWords | null {
  const t = (key: Parameters<typeof erisText>[1], params?: Record<string, string | number>) =>
    erisText(lang, key, params);
  const { cut, stopped, ended, updated, next } = facts;
  const resumable = Boolean(cut) || stopped.length > 0;
  if (!resumable && ended.length === 0 && !updated) return null;

  const lines: string[] = [];
  if (facts.windows > 0) lines.push(t("back.windows", { n: facts.windows }));
  for (const run of ended.slice(0, MOST))
    lines.push(t(run.failed ? "back.failed" : "back.ended", { what: short(run.title) }));
  if (cut) {
    const what = short(cut.asked);
    lines.push(
      cut.done.length
        ? t("back.cut", { what, done: cut.done.slice(0, MOST).map(short).join(", ") })
        : t("back.cutEarly", { what }),
    );
  }
  for (const task of stopped.slice(0, MOST)) lines.push(t("back.stopped", { what: short(task) }));
  if (next && next.start >= now) {
    const minutes = Math.round((next.start - now) / MINUTE);
    const at = clock(next.start, lang);
    const what = short(next.title);
    lines.push(
      minutes < 180
        ? t("back.next", { at, what, minutes: Math.max(1, minutes) })
        : t("back.nextLater", { at, what }),
    );
  }

  const first = cut ? short(cut.asked) : stopped[0] ? short(stopped[0]) : undefined;
  const say = first
    ? t("back.sayStopped", { what: first })
    : updated
      ? t("back.sayUpdated", { version: updated })
      : undefined;
  return {
    title: updated ? t("back.titleUpdated", { version: updated }) : t("back.title"),
    lines,
    ...(say ? { say } : {}),
    resumable,
  };
}

/** The line she runs as her turn on "continue": the request, and what was already done. */
export function againLine(lang: Language, cut: CutTurn): string {
  return cut.done.length
    ? erisText(lang, "back.again", { what: cut.asked, done: cut.done.join(", ") })
    : erisText(lang, "back.againEarly", { what: cut.asked });
}

/** What she also hears as yes to "pick it up", in each language, by how the line starts. */
export const CONTINUE_WORDS: Readonly<Record<Language, readonly string[]>> = {
  ko: ["이어서", "계속해", "계속 해", "다시 해"],
  en: ["continue", "go on", "carry on", "pick it up", "resume"],
  ja: ["続けて", "再開"],
  zh: ["继续", "接着"],
  fr: ["continue", "reprends", "reprenez"],
  de: ["weiter", "mach weiter", "fortsetzen"],
};
