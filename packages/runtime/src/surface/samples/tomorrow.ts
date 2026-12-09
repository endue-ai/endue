/** Sample surface Eris made: tomorrow's list, as a universal list view with inline data (ADR 0103). */
import type { Language, UniversalView } from "@endue-ai/bridge";
import { surfaceText } from "./universal";

const ITEMS = ["sample.standup", "sample.notes", "sample.flights", "sample.overlap"] as const;

export function tomorrowView(lang: Language): UniversalView {
  const entries = ITEMS.map((key, i) => ({
    id: `tomorrow-${i + 1}`,
    title: surfaceText(lang, key),
  }));
  return { type: "list", source: { data: { entries } } };
}
