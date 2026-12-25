/**
 * What a task of hers does now in the words a person uses for it ("메일에서 찾는 중"), for the calls
 * that have them: her island's strip, the task panel (`shell/task-detail.ts`) and the chat a request
 * came from (ADR 0960) say it the same. A call without words of its own is named by its app and its
 * title as before. Pure.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";
import type { ErisTask } from "./tasks";

type Doing =
  | "mailFind"
  | "mailWrite"
  | "mailSend"
  | "notesFind"
  | "notesWrite"
  | "calendarFind"
  | "calendarWrite"
  | "contacts"
  | "files"
  | "web";

/** What a call of a command does, the first that fits. */
const DOES: readonly (readonly [RegExp, Doing])[] = [
  [
    /^(desk\.apple-mail\.send|endue\.mail\.send|endue\.mail\.send-message|endue\.mail-accounts\.mail\.send)$/,
    "mailSend",
  ],
  [
    /^(desk\.apple-mail\.draft|endue\.mail\.(compose|draft|edit-draft|reply|forward))$/,
    "mailWrite",
  ],
  [
    /^(desk\.apple-mail\.(find|read|save-files)|endue\.mail\.(search|latest|find|read|show|open|mailbox|refresh))$/,
    "mailFind",
  ],
  [
    /^(desk\.apple-notes\.(find|read)|endue\.notes\.(find|show|open-note|search-open))$/,
    "notesFind",
  ],
  [/^(desk\.apple-notes\.add|endue\.notes\.(add|append|new|replace))$/, "notesWrite"],
  [/^(desk\.calendar\.save|endue\.calendar\.new)$/, "calendarWrite"],
  [/^endue\.calendar\./, "calendarFind"],
  [/^desk\.contacts\.find$/, "contacts"],
  [/^(endue\.files\.(list|read)|desk\.search)$/, "files"],
  [/^(endue\.search\.web|endue\.web\.read|desk\.safari\.read|endue\.browser\.(go|read))$/, "web"],
];

/** Saving a message's files ends the looking: what comes after it is written with them. */
const FOUND = "desk.apple-mail.save-files";

/** What `t` does now; undefined where no words of a person's fit its latest call. */
export function doingOf(t: Pick<ErisTask, "command" | "steps">): Doing | undefined {
  if (!t.command) return undefined;
  const doing = DOES.find(([is]) => is.test(t.command as string))?.[1];
  if (t.steps?.some((r) => r.state === "working")) return doing;
  // Between two calls she reads what came and thinks about what is next.
  if (t.command === FOUND) return "mailWrite";
  return doing === "mailSend" ? undefined : doing;
}

/** That in words, short enough for the strip. */
export function doingWords(
  lang: Language,
  t: Pick<ErisTask, "command" | "steps">,
): string | undefined {
  const doing = doingOf(t);
  return doing && erisText(lang, `doing.${doing}`);
}
