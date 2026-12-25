/** The words of her answer place (ADR 0875): the pager, the windows, the parts' own words. */
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Lang } from "../shell/copy";
import * as catalogs from "./catalogs";
import type { AnswerWords } from "./render";

const text = moduleText("erisAnswer", catalogs);

export type ErisAnswerCopyKey = KeyOf<keyof typeof catalogs.en, "erisAnswer">;

export function answerText(lang: Lang, key: ErisAnswerCopyKey, vars: Record<string, string> = {}) {
  return text(lang, key, vars);
}

/** The words the parts say themselves, in `lang`. */
export function partWords(lang: Lang): AnswerWords {
  // Unfilled: the parts fill {n} and {m} themselves.
  const t = (key: ErisAnswerCopyKey) => text(lang, key);
  return {
    prev: t("prev"),
    next: t("next"),
    stepOf: t("stepOf"),
    best: t("best"),
    up: t("up"),
    down: t("down"),
    flat: t("flat"),
    table: t("table"),
    value: t("value"),
    less: t("less"),
    more: t("more"),
  };
}
