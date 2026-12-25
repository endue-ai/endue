/**
 * An installed market app's Updates choice in its detail in Settings › Market (ADR 0914): update it
 * automatically (the default; only an update that changes nothing for the person), ask first, or
 * keep this version, which also leaves its updates untold. A change calls app.set_updates through
 * `set`. An official app follows the desk's release list and an app not installed has nothing to
 * choose: neither has the part, as their listing says no `updates`.
 */
import type { MarketListing, MarketUpdates } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { say } from "./market-words";

const CHOICES = [
  ["automatic", "updatesAutomatic"],
  ["ask", "updatesAsk"],
  ["pinned", "updatesPinned"],
] as const satisfies ReadonlyArray<readonly [MarketUpdates, string]>;

export function updatesPart(
  listing: MarketListing,
  language: SettingsLanguage,
  set: (updates: MarketUpdates) => void,
): HTMLElement | null {
  const { updates } = listing;
  if (!updates || listing.installed === undefined || listing.signer === "release") return null;
  const label = say(language, "updates");
  const select = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": label,
      "data-key": "market-updates",
      onChange: () => set(select.value as MarketUpdates),
    },
    CHOICES.map(([value, words]) => h("option", { value }, say(language, words))),
  );
  select.value = updates;
  return h("div", { class: "market-detail-part" }, h("h3", {}, label), select);
}
