/** Reading the room's words, from their catalogs (messages/, ADR 0250). */
import type { AttentionSignal, Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

export type AttentionCopy = KeyOf<keyof typeof catalogs.en, "attention">;

const text = moduleText("attention", catalogs);

export const attentionText = (lang: Language, key: AttentionCopy, params?: MessageParams): string =>
  text(lang, key, params);

/** A signal's name, as Settings lists it. */
export const signalText = (lang: Language, signal: AttentionSignal): string =>
  text(lang, `signal.${signal}`);
