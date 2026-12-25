/**
 * What changed in an update, in the market's words (ADR 0933): an entry's `notes`, which the core
 * passes on only for a signed market, as plain text. The update review, the app's detail and the
 * entry's detail in Settings › Market show them under the version they are about and the market's
 * host, set as text: a link or markup in them is shown as it was written and does nothing. Update
 * all's review shows the first `SHORT` characters; the app's detail shows them whole.
 */
import type { MarketListing } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { hostOf, say } from "./market-words";

/** The characters of notes Update all's review shows of each app. */
export const SHORT = 280;

/** `text` cut to `most` characters, with an ellipsis when it was longer. */
export const shortened = (text: string, most: number) => {
  const chars = [...text];
  return chars.length > most ? `${chars.slice(0, most).join("").trimEnd()}…` : text;
};

/**
 * The notes of the update `listing` offers, or nothing: none for a listing without notes, one whose
 * signer is not a signed market, or one that offers no update. `most` cuts them.
 */
export function notesPart(
  listing: MarketListing,
  language: SettingsLanguage,
  most?: number,
): HTMLElement | null {
  const { entry, signer, state, market } = listing;
  const notes = entry.notes?.trim();
  if (!notes || signer !== "market" || state !== "update") return null;
  return h(
    "div",
    { class: "market-notes", "data-part": "notes" },
    h("h3", {}, say(language, "notesTitle", { version: entry.version })),
    h("p", { class: "market-notes-from" }, say(language, "notesFrom", { host: hostOf(market) })),
    h("p", { class: "market-notes-text" }, most ? shortened(notes, most) : notes),
  );
}
