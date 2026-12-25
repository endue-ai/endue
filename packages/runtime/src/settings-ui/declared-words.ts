/**
 * How a declared setting is named and said in Settings: its key as words, a choice as a drop-down
 * shows it, a description without the decision records it names, and the core settings Advanced
 * shows under words of their own in this module's catalog (ADR 0945).
 */
import { LANGUAGE_NAMES, LANGUAGES } from "@endue-ai/bridge";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

/** The key after its owner's id, as words: `week-start` of `endue.calendar` reads "Week start". */
export function settingTitle(key: string, owner: string): string {
  const rest = key.startsWith(`${owner}.`) ? key.slice(owner.length + 1) : key;
  const words = rest.replace(/[-_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A choice as a drop-down shows it: one plain word starts with a capital ("previous" reads
 * "Previous"); a name such as `utf-8` or `euc-kr` is shown as written. The value stays as it is. */
export function choiceText(value: string): string {
  return /^[a-z]+$/.test(value) ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/** The core settings Advanced shows under words of their own, by key: `core.<name>.title`, `.hint`. */
const CORE_WORDS: Record<string, string> = {
  "desk.agents.watch": "agentsWatch",
  "desk.eris.answer-window": "answerWindow",
  "desk.eris.baton-hold": "batonHold",
  "desk.eris.subtitles.from": "subtitlesFrom",
  "desk.eris.subtitles.keep": "subtitlesKeep",
  "desk.eris.subtitles.mine": "subtitlesMine",
  "desk.eris.subtitles.allowed": "subtitlesAllowed",
  "desk.eris.subtitles.promises": "subtitlesPromises",
  "desk.eris.subtitles.promises-allowed": "subtitlesPromisesAllowed",
  "desk.surfaces.live": "surfacesLive",
};

/** A description as a person reads it: the decision records it names stay in the code. */
export function plainDescription(text: string): string {
  return text
    .replace(/\s*\(ADR \d+(?:, ADR \d+)*\)/g, "")
    .replace(/\s+([.,:;])/g, "$1")
    .trim();
}

/** A choice that is one of the desk's languages reads as that language's own name. */
export const choiceName = (value: string): string =>
  (LANGUAGE_NAMES as Record<string, string | undefined>)[value] ?? choiceText(value);

/** A core setting's own name and line in `language`, and both in every language for the search;
 * undefined for a key the catalog has no words for. */
export function coreWords(
  key: string,
  language: SettingsLanguage,
): { title: string; hint: string; known: string[] } | undefined {
  const own = Object.hasOwn(CORE_WORDS, key) ? CORE_WORDS[key] : undefined;
  if (!own) return undefined;
  const say = (lang: SettingsLanguage, part: "title" | "hint") =>
    settingsText(lang, `core.${own}.${part}` as SettingsCopy);
  return {
    title: say(language, "title"),
    hint: say(language, "hint"),
    known: LANGUAGES.flatMap((lang) => [say(lang, "title"), say(lang, "hint")]),
  };
}
