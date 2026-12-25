// The app's words: ctx.messages held here, so the pure functions that build what the page shows can
// say it without passing a lookup through every call. A failure is a `Said`: its message is English
// (what an agent reads as the command's answer), its code and parameters are worded where a person
// sees them (`failure`), and the error it was made of says why.
import { caught, worded } from "@endue-ai/ui";

/** @typedef {import("@endue-ai/app-sdk").AppMessages} Messages */

/** @type {Messages | undefined} */
let held;

/** @param {Messages | undefined} messages */
export const useMessages = (messages) => {
  held = messages;
};

/** A message of the catalog; the id itself before there is one. @param {string} id @param {Record<string, string | number>} [params] */
export const t = (id, params) => held?.t(id, params) ?? id;

/** The desk's language, for Intl. */
export const language = () => held?.language() ?? "en";

export class Said extends Error {
  /**
   * @param {string} code the id `error.<code>` @param {Record<string, string | number | string[]>} params
   * @param {string} english @param {unknown} [cause] the bridge's error, or a connector's
   */
  constructor(code, params, english, cause) {
    super(cause === undefined ? english : worded(english, cause, "en").message, { cause });
    this.code = code;
    this.params = params;
  }
}

/**
 * An error as a person reads it: the kit's panel. What the app itself does not do is no fault.
 * @param {unknown} error @returns {import("@endue-ai/ui").ErrorPanel}
 */
export function failure(error) {
  if (!(error instanceof Said)) return caught(error);
  const { names } = error.params;
  const said = t(`error.${error.code}`, {
    ...error.params,
    ...(Array.isArray(names) ? { names: anyOf(names) } : {}),
  });
  return error.cause === undefined ? { text: said, tone: "warning" } : caught(error.cause, said);
}

/** Names as a sentence lists them: "Slack", "Slack or Discord", "Discord, Matrix or Slack". @param {string[]} names */
export const anyOf = (names) =>
  names.length < 2
    ? (names[0] ?? "")
    : t("list.or", {
        names: names.slice(0, -1).join(t("list.separator")),
        last: names.at(-1) ?? "",
      });

/** The same in English, for the message an agent reads. @param {string[]} names */
export const englishOr = (names) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;

/**
 * A shortcut hint in this computer's keys: the catalogs write Mod+, which is ⌘ on a Mac (with ⇧ for
 * Shift) and Ctrl+ elsewhere. A text without Mod+ comes back as it is.
 * @param {string} text
 * @param {string} [platform] navigator.platform
 */
export function shortcut(text, platform = globalThis.navigator?.platform ?? "") {
  if (!text.includes("Mod+")) return text;
  if (!/^(Mac|iPhone|iPad)/.test(platform)) return text.replaceAll("Mod+", "Ctrl+");
  return text.replaceAll("Mod+Shift+", "⇧⌘").replaceAll("Mod+", "⌘");
}
