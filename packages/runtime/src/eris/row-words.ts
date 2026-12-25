/**
 * How a row of her work says what it did (FT-06, ADR 0409): one rule for her turn's card, the task
 * panel and the islands. An app's command title leads with the app ("Local agents: list the
 * agents") while the row already says whose it is, so the row is named by that lead, in the
 * desk's language, and says only what it did ("List the agents"). A failure says what went wrong in
 * the person's words (`failure-words.ts`): an error the desk knows by its words or its code, else
 * the command's own sentences meant for the person. The command's own words stay for whoever looks
 * closer.
 * Pure.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";
import { failureWords } from "./failure-words";
import type { Row } from "./turn-model";

export { type Failure, type FailureKind, failureOf, failureWords } from "./failure-words";

/** A title's lead, the app's name: short, before a colon and a space, or a full-width colon. */
const LEAD = /^([^:：\n]{1,40})(?::\s+|：\s*)(\S.*)$/;

/** `title` as its app's name, when it leads with one, and what the command does. */
export function splitTitle(title: string | undefined): { app?: string; action?: string } {
  const m = title ? LEAD.exec(title.trim()) : null;
  if (!m?.[1] || !m[2]) return title?.trim() ? { action: title.trim() } : {};
  return { app: m[1].trim(), action: m[2] };
}

/**
 * The first letter of what follows a lead: "list the agents" reads as "List the agents". The name
 * "endue" is always lowercase.
 */
const capital = (text: string) =>
  /^endue\b/.test(text) ? text : text.charAt(0).toLocaleUpperCase() + text.slice(1);

/** What the row's call does, without the app's name the row already says. */
export function rowTitle(row: Pick<Row, "name" | "title">): string {
  const { app, action } = splitTitle(row.title);
  if (!action) return row.name;
  return app ? capital(action) : action;
}

/** A failed row's sentence: what it did, and why it failed. */
export function failedSentence(lang: Language, row: Pick<Row, "name" | "title" | "message">) {
  const title = rowTitle(row);
  const message = failureWords(lang, row.message);
  return message
    ? erisText(lang, "turn.failed", { title, message })
    : erisText(lang, "turn.failedPlain", { title });
}
