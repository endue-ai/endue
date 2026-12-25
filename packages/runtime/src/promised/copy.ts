/** The words of what was promised in a call (ADR 0951), from their catalogs (messages/, ADR 0250). */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import { closed } from "../i18n/particles";
import * as catalogs from "./catalogs";

export type PromisedCopy = KeyOf<keyof typeof catalogs.en, "promised">;

const text = moduleText("promised", catalogs);

export const promisedText = (lang: Language, key: PromisedCopy, params?: MessageParams): string =>
  text(lang, key, params);

/** Korean joins what a sentence takes with a particle that goes by the sound before it. */
const korean = (things: readonly string[]): string => {
  const last = things.length - 1;
  return things
    .map((thing, i) => {
      if (i === last) return `${thing}${closed(thing) ? "을" : "를"}`;
      if (i === last - 1) return `${thing}${closed(thing) ? "과" : "와"} `;
      return `${thing}, `;
    })
    .join("");
};

/** The languages that join them otherwise than as a list. */
const JOINS: Partial<Record<Language, (things: readonly string[]) => string>> = { ko: korean };

/** `things` as a sentence takes them: "견적서와 회의 초대를", "the quote and the invitation". */
export function thingsText(lang: Language, things: readonly string[]): string {
  const list = () => new Intl.ListFormat(lang, { type: "conjunction" }).format(things);
  return JOINS[lang]?.(things) ?? list();
}
