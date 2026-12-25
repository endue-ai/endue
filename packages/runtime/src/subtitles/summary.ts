/**
 * Her summary at the end of a call with subtitles (ADR 0850): the transcript, in memory, goes once
 * to the desk's brain with brain.ask, and the tool's arguments are the summary, its decisions and
 * its to-dos, read only where they match (never JSON out of words). The to-dos reach Reminders only
 * after the person's yes to her question (`todoAsk`), all of them in one save.
 */
import type { Language } from "@endue-ai/bridge";
import type { Ask } from "../eris/asks";
import type { AskTool } from "../propose/asker";
import type { Said } from "./lines";

/** The most to-dos and decisions taken, and the longest of each. */
export const MAX_TODOS = 10;
export const MAX_DECISIONS = 10;
export const MAX_ITEM = 200;
/** Fewer lines than this make no summary. */
export const LEAST_LINES = 3;
/** The most characters of transcript the prompt holds: its newest lines. */
const MAX_TRANSCRIPT = 24_000;

export interface Summary {
  summary: string;
  decisions: string[];
  todos: string[];
}

const LANGUAGE: Record<Language, string> = {
  ko: "Korean",
  en: "English",
  ja: "Japanese",
  zh: "Simplified Chinese",
  fr: "French",
  de: "German",
};

export const SUMMARY_TOOL: AskTool = {
  name: "meeting_summary",
  description:
    "The summary of the call: a few sentences, the decisions made, and the to-dos, each one short line.",
  schema: {
    type: "object",
    properties: {
      summary: { type: "string", maxLength: 2000 },
      decisions: { type: "array", maxItems: 20, items: { type: "string", maxLength: 400 } },
      todos: { type: "array", maxItems: 20, items: { type: "string", maxLength: 400 } },
    },
    required: ["summary", "decisions", "todos"],
    additionalProperties: false,
  },
};

/** The transcript as the prompt holds it: one line each, translated where it was, newest kept. */
function transcriptOf(lines: readonly Said[]): string {
  const all = lines.map((l) => (l.text && l.text !== l.heard ? `${l.text} (${l.heard})` : l.heard));
  const out: string[] = [];
  let size = 0;
  for (const line of all.reverse()) {
    size += line.length + 1;
    if (size > MAX_TRANSCRIPT) break;
    out.push(line);
  }
  return out.reverse().join("\n");
}

/** The prompt for the summary of `lines`, written in `lang`; `done`, what the person promised and
 * is prepared already (ADR 0951), is no to-do any more. */
export function summaryPrompt(
  lines: readonly Said[],
  lang: Language,
  done: readonly string[] = [],
): string {
  return [
    `The lines of a call or video that one person followed with subtitles, in order. Write in ${LANGUAGE[lang]}.`,
    "Give a summary of a few sentences, the decisions that were made, and the to-dos: what someone agreed or was asked to do, each one short line that starts with what to do, naming who when it is not the person. Leave out what was not said. No decisions or to-dos: empty lists.",
    ...(done.length ? [`Done already, so no to-dos: ${done.join("; ")}.`] : []),
    "",
    transcriptOf(lines),
  ].join("\n");
}

/** One item: trimmed, on one line, at most `MAX_ITEM` characters. */
const itemOf = (value: unknown): string => {
  if (typeof value !== "string") return "";
  const line = value.replace(/\s+/gu, " ").trim();
  return [...line].length > MAX_ITEM ? `${[...line].slice(0, MAX_ITEM - 1).join("")}…` : line;
};

/** The items of `value`, a list of text: without empties or repeats, at most `most`. */
function itemsOf(value: unknown, most: number): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value.map(itemOf)) {
    const key = item.toLocaleLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length === most) break;
  }
  return out;
}

/** `todos` with what is `left` of the person's promises first, each once. */
export function withLeft(todos: readonly string[], left: readonly string[]): string[] {
  return itemsOf([...left, ...todos], MAX_TODOS);
}

/** The to-dos the brain's tool call gives; none from anything else. */
export const todosOf = (value: unknown): string[] =>
  itemsOf((value as { todos?: unknown } | undefined)?.todos, MAX_TODOS);

/** The summary the brain's tool call gives, or undefined when it gave none that reads. */
export function summaryOf(value: unknown): Summary | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const given = value as { summary?: unknown; decisions?: unknown };
  const summary = typeof given.summary === "string" ? given.summary.trim() : "";
  if (!summary) return undefined;
  return {
    summary: summary.slice(0, 2000),
    decisions: itemsOf(given.decisions, MAX_DECISIONS),
    todos: todosOf(value),
  };
}

/**
 * Her question whether the to-dos go to Reminders: a yes saves all of them in one batch, a no
 * leaves them in her card only. `line` is the question as she says it.
 */
export function todoAsk(
  id: string,
  line: string,
  todos: readonly string[],
  save: (todos: readonly string[]) => Promise<boolean>,
): Ask {
  return {
    id: `held:${id}`,
    kind: "held",
    line,
    tier: 2,
    yes: () => save(todos),
    no: () => undefined,
  };
}
