/**
 * Who stands behind a market entry, in one line (ADR 0865): read from the key the desk checked
 * (`MarketListing.signer`, ADR 0863), never from the entry's name, publisher, description or tags,
 * nor from its market's URL. Only `signer: "release"` says "endue official". A signed market's
 * entry names its publisher in quotation marks with the market's host, since the market's key vouches
 * for the index, not a publisher's key (ADR 0836). A verified entry no key signed is the endue index's
 * (ADR 0107); anything else is not verified, with where it comes from.
 */
import type { MarketListing } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { hostOf, say } from "./market-words";

/** The four kinds of line, as `data-signer` names them. */
export type SignerKind = "release" | "market" | "index" | "none";

export function signerOf({ signer, verified }: MarketListing): SignerKind {
  if (signer === "release") return "release";
  if (signer === "market") return "market";
  return verified ? "index" : "none";
}

/** The longest publisher's name the line quotes, cut with an ellipsis past it. */
const PUBLISHER_MAX = 60;

/**
 * A publisher's name as the line quotes it: without quotation marks of its own, the line's separator
 * or characters that are not drawn (direction overrides among them), so its words stay inside the
 * quotation and cannot close it to write a line of their own.
 */
export function quotedPublisher(publisher: string): string {
  const plain = publisher
    .replace(/\s+/gu, " ")
    .replace(/[\p{Cc}\p{Cf}"“”„‟«»‹›「」『』〝〞〟＂·]/gu, "")
    .replace(/ {2,}/g, " ")
    .trim();
  const chars = [...plain];
  return chars.length > PUBLISHER_MAX ? `${chars.slice(0, PUBLISHER_MAX - 1).join("")}…` : plain;
}

/** The line in words. The publisher is the index's text and stays text inside its quotation marks. */
export function signerText(listing: MarketListing, language: SettingsLanguage): string {
  const host = hostOf(listing.market);
  switch (signerOf(listing)) {
    case "release":
      return say(language, "official");
    case "market":
      return say(language, "signedBy", {
        publisher: quotedPublisher(listing.entry.publisher),
        host,
      });
    case "index":
      return say(language, "index");
    default:
      return say(language, "notVerified", { host });
  }
}

/** The line as the row and the detail draw it, its kind in `data-signer`. */
export const signerLine = (listing: MarketListing, language: SettingsLanguage) =>
  h(
    "b",
    { class: "market-signer", "data-signer": signerOf(listing) },
    signerText(listing, language),
  );
