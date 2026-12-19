/**
 * A failed call as the settings window says it. The core writes its errors in English: an English
 * desk shows the core's own words, which name what failed; any other language shows the catalog's
 * sentence for the bridge's error code, and keeps the core's words in the element's title for
 * whoever needs them. The method and code the bridge puts before a message never show.
 */
import { BridgeCallError, type ErrorCode } from "@endue-ai/bridge";
import { type SettingsLanguage, settingsText } from "./copy";

type Failure = ErrorCode | "other";

/** The core's words of `error`, without the `method: code: ` the bridge puts before them. */
export function failureDetail(error: unknown): string {
  if (error instanceof BridgeCallError) {
    const prefix = `${error.method}: ${error.code}: `;
    return error.message.startsWith(prefix) ? error.message.slice(prefix.length) : error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/** The bridge's error code of `error`, when it carries one. */
function codeOf(error: unknown): Failure {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.length > 0 ? (code as ErrorCode) : "other";
}

/** What `error` says to the person in `language`, and the core's words behind it. */
export function failureText(
  language: SettingsLanguage,
  error: unknown,
): { text: string; detail: string } {
  const detail = failureDetail(error);
  if (language === "en") return { text: detail, detail };
  const said = settingsText(language, `failure.${codeOf(error)}` as never);
  // A code this catalog does not know yet falls back to the general sentence, never to its key.
  const text = said.startsWith("settingsUi.") ? settingsText(language, "failure.other") : said;
  return { text, detail };
}

/** Show `error` in `alert`: the person's language, the core's words in its title. */
export function showFailure(alert: HTMLElement, language: SettingsLanguage, error: unknown): void {
  const { text, detail } = failureText(language, error);
  alert.textContent = text;
  if (text === detail) alert.removeAttribute("title");
  else alert.title = detail;
}
