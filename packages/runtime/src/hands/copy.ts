/** The hand gestures' words, from their catalogs (messages/, ADR 0250). */
import type { Language } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";
import type { Gesture } from "./types";

export type HandsCopy = KeyOf<keyof typeof catalogs.en, "hands">;

const text = moduleText("hands", catalogs);
const camel = (id: string) => id.replace(/[-.]([a-z])/g, (_, c: string) => c.toUpperCase());

export const handsText = (lang: Language, key: HandsCopy): string => text(lang, key);

/** A gesture's name, as the settings list it. */
export const gestureText = (lang: Language, gesture: Gesture): string =>
  text(lang, `gesture.${camel(gesture)}` as HandsCopy);

/** A hand action's name (`pointer.click`), or undefined for a command. */
export function actionText(lang: Language, action: string): string | undefined {
  const key = `action.${camel(action)}` as HandsCopy;
  return `hands.${key}` in catalogs.en ? text(lang, key) : undefined;
}
