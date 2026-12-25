/**
 * What goes on now, as her island over other apps says it: a row per task of hers that runs and
 * per piece of work she handed to an agent that still goes, the newest first, her own before the
 * agents'. A row says who, what was asked, and what they do now in the task panel's own words
 * (`shell/task-detail.ts`, `agent-steps.ts`), so the island and the desk never disagree. Pure.
 */
import type { DeskState } from "../shell/state";
import { summaryOf, type Tr } from "../shell/task-detail";
import { rowGist } from "./agent-steps";
import { erisText } from "./copy";
import { helperLabel } from "./delegation";
import { busy, handedOf } from "./handed";

/** As many rows as the island lists; the rest it counts. */
export const WORK_ROWS = 4;
/** The most of a line a row carries: the island cuts it to its own width. */
const MAX = 140;

export interface IslandWork {
  /** The agent's name; none for a task of her own. */
  who?: string;
  /** What was asked: its first line. */
  what: string;
  /** What they do now, when that says more than what was asked. */
  now?: string;
}

/** The first line of `text` that says something, held to `MAX` characters. */
export const firstLine = (text: string): string => {
  const line =
    text
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean) ?? "";
  const letters = [...line];
  return letters.length > MAX ? `${letters.slice(0, MAX - 1).join("")}…` : line;
};

const row = (who: string, asked: string, doing: string): IslandWork => {
  const what = firstLine(asked);
  const now = firstLine(doing);
  return { ...(who ? { who } : {}), what, ...(now && now !== what ? { now } : {}) };
};

/** The rows of what goes on, at most `WORK_ROWS`, and how many `more` there are; `at` is the
 * desk's clock now. */
export function workNow(
  s: Pick<DeskState, "lang" | "erisTasks" | "helpers" | "localSteps">,
  tr: Tr,
  at: number,
): { work: IslandWork[]; more: number } {
  const hers = s.erisTasks
    .filter((t) => t.state === "running")
    .map((t) => row("", t.line, summaryOf(s.lang, tr, t, handedOf(t, s.helpers), at).text))
    .reverse();
  const handed = s.helpers
    .filter(busy)
    .map((h) => row(h.name, h.task, rowGist(s, h) ?? erisText(s.lang, helperLabel(h))));
  const all = [...hers, ...handed];
  return { work: all.slice(0, WORK_ROWS), more: Math.max(0, all.length - WORK_ROWS) };
}
