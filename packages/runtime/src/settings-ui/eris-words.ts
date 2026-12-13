/**
 * Settings › Eris voice › Your words (ADR 0696): the names and phrases she should hear as the
 * person says them (a project, a person, an agent, a phrase of their own), one comma separated
 * line kept as the list `desk.eris.words`. The desk's on-device recognisers start each line with
 * them, ahead of what she gathers herself, and a line that almost says one is asked back. Saying
 * "그건 X라고 해" adds a word too, kept in her memory. Nothing here leaves this computer; only the
 * person changes it.
 */
import { ERIS_WORDS } from "../core/defaults";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsLanguage, settingsText } from "./copy";

/** The most words kept: a recogniser takes about a hundred phrases at most. */
export const MOST_WORDS = 100;

/** The words a line of text holds: comma separated, trimmed, each once, at most `MOST_WORDS`. */
export function wordsOf(line: string): string[] {
  const seen = new Set<string>();
  return line
    .split(/[,，、]/)
    .map((word) => word.trim().slice(0, 40))
    .filter((word) => word && !seen.has(word.toLowerCase()) && seen.add(word.toLowerCase()))
    .slice(0, MOST_WORDS);
}

/** The words as kept: a list, or a comma separated line typed into init.yaml. */
export function keptWords(value: unknown): string[] {
  if (typeof value === "string") return wordsOf(value);
  if (!Array.isArray(value)) return [];
  return wordsOf(value.filter((word) => typeof word === "string").join(","));
}

/** The group, and what stops it following changes made elsewhere. */
export function mountWordSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: Parameters<typeof settingsText>[1]) => settingsText(language, key);
  const shown = () => keptWords(settings.get<unknown>(ERIS_WORDS)).join(", ");
  const input = h("input", {
    type: "text",
    class: "input",
    placeholder: tr("erisWordsExample"),
    "aria-label": tr("erisWords"),
    "data-key": "eris-words",
    onChange: () => {
      settings.set(ERIS_WORDS, wordsOf(input.value));
      input.value = shown();
    },
  });
  input.value = shown();
  const off = settings.onChange((keys) => {
    if (keys.includes(ERIS_WORDS)) input.value = shown();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-words" },
    h("h3", {}, tr("erisWordsGroup")),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row", "data-setting": ERIS_WORDS },
        h(
          "div",
          { class: "settings-row-label" },
          h("span", {}, tr("erisWords")),
          h("p", {}, tr("erisWordsHint")),
        ),
        input,
      ),
    ),
  );
  return { el, dispose: off };
}
