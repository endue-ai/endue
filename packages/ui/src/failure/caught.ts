/**
 * Whose words an error has. A page catches three kinds: the bridge's or the system's own, whose kind
 * says why; what another app's command answered, which has that app's words after a prefix; and a
 * sentence the page made for the person itself. `caught` makes the right panel of any of them, and
 * `worded` is the error to throw on, for a page whose caller shows its message.
 */
import { failureKind, failureText, isRaw, ownText } from "./kind";
import type { ErrorPanel } from "./panel";
import { ended, failureWords } from "./words";

/** What `ctx.commands.run` puts before the words of the app that failed (app-sdk, CommandFailed). */
const ANSWERED = /^([\w.-]+): (?:failed|cancelled): (?:\1: )?/;

/**
 * A failure that another program or a service told in a text, as a panel: a sentence it wrote for a
 * person says why, and what the kit knows as a system's own error stays behind Details.
 */
export function reported(said: string, title?: string): ErrorPanel {
  const known = failureKind(said) !== "other" || isRaw(said);
  if (title === undefined) return known ? { error: said } : { text: said };
  return known ? { title, error: said } : { title, cause: said };
}

/** An error whose message is a sentence, over the one it was made of. */
interface Worded extends Error {
  said: string;
}

const isWorded = (error: unknown): error is Worded =>
  error instanceof Error && typeof (error as Partial<Worded>).said === "string";

/**
 * An error for the page to throw on, where a caller shows its message: the desk's notice for a file
 * that does not open, an agent's answer. It reads `said`, what happened in the page's own words, then
 * why; an error of no known kind keeps its own words there. `caught` tells the two apart again.
 */
export function worded(said: string, error?: unknown, language = pageLanguage()): Error {
  const own = answered(error);
  const why = failureKind(own) === "other" ? failureText(own) : failureWords(own, language).cause;
  const text = why === "" || said.includes(why) ? said : then(said, why);
  return Object.assign(new Error(text, { cause: error }), { said });
}

/** What another app's command answered, without that command's name; any other error as it is. */
function answered(error: unknown): unknown {
  const text = failureText(error);
  const [prefix] = ANSWERED.exec(text) ?? [];
  return prefix === undefined ? error : text.slice(prefix.length);
}

/** One sentence after another. Chinese and Japanese leave no space between them. */
function then(said: string, next: string): string {
  const first = ended(said);
  return /[。！？：]$/u.test(first) ? first + next : `${first} ${next}`;
}

/**
 * Why, and what to do, in one text: the body of a notice (`ui.notify`) under a title that says what
 * happened. An error of no known kind says its own words, since a notice has no Details.
 */
export function failureNotice(error: unknown, language = pageLanguage()): string {
  if (isWorded(error)) return error.message;
  const { cause, error: raw } = caught(error, "");
  if (typeof cause === "string") return cause;
  if (failureKind(raw) === "other") return ownText(raw);
  const { cause: why, fix } = failureWords(raw, language);
  return fix === "" ? why : then(why, fix);
}

/**
 * What was caught, as a panel, whoever wrote it. `title` is what happened, in the page's words; without
 * one, the error's own sentence is.
 */
export function caught(error: unknown, title?: string): ErrorPanel {
  if (isWorded(error)) {
    const { said, cause } = error;
    if (cause !== undefined) return caught(cause, title ?? said);
    return title === undefined ? { text: said } : { title, cause: said };
  }
  const text = failureText(error);
  const answer = ANSWERED.exec(text);
  if (answer) return reported(text.slice(answer[0].length), title);
  if (failureKind(error) !== "other" || isRaw(error) || text === "")
    return title === undefined ? { error } : { title, error };
  return title === undefined ? { text } : { title, cause: text };
}

/** The page's language, English where there is no page (a worker, a test). */
const pageLanguage = (): string =>
  (globalThis.document as Document | undefined)?.documentElement?.lang || "en";
