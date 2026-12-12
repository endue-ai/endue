/** The words of how Eris is doing (ADR 0666), in the desk's languages. */
import type { Language, MessageParams } from "@endue-ai/bridge";
import { type KeyOf, moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";

const text = moduleText("metrics", catalogs);
export type MetricsKey = KeyOf<keyof typeof catalogs.en, "metrics">;

export const metricsText = (lang: Language, key: MetricsKey, params?: MessageParams): string =>
  text(lang, key, params);
