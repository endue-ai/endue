/**
 * An entry's detail in Settings › Market (ADR 0865), opened from its name: its mark and name, the signer
 * line, version, size and licence, the publisher's description (under "From the publisher" for what the
 * release did not sign, without a heading for an official app), the release's groups it is in, and
 * what installing it allows in the review's words, for an installed market app how it is updated
 * (ADR 0914), and for an update the market's notes on its version (ADR 0933). Install opens the same
 * review as the row's; Back returns to the list. Everything the index wrote is set as text.
 */
import type { MarketListing } from "@endue-ai/bridge";
import { failureLine } from "../failure";
import { markOfApp } from "../shell/app-icons";
import { h } from "../shell/dom";
import { permissionList } from "./market-ask";
import { notesPart } from "./market-notes";
import type { EntryParts } from "./market-row";
import { signerLine } from "./market-signer";
import { groupText, say, sizeText } from "./market-words";

const part = (...children: Array<HTMLElement | string | null>) =>
  h("div", { class: "market-detail-part" }, children);
/** A detail's part around `child`, or nothing when there is none. */
const inPart = (child: HTMLElement | null) => (child ? part(child) : null);

export function marketDetail(
  listing: MarketListing,
  parts: EntryParts,
  back: () => void,
): HTMLElement {
  const { entry, signer, state } = listing;
  const { language } = parts;
  const tr = (key: Parameters<typeof say>[1]) => say(language, key);
  const official = signer === "release";
  const allows = entry.permissions ?? listing.added;
  const groups = official ? (listing.groups ?? []) : [];
  const facts = [
    say(language, "version", { version: entry.version }),
    sizeText(entry.size, language),
    entry.license,
  ].join(" · ");
  return h(
    "section",
    { class: "settings-group market-detail", "data-detail": entry.id },
    h(
      "div",
      { class: "market-detail-bar" },
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-key": "market-back",
          onClick: back,
        },
        tr("back"),
      ),
    ),
    h(
      "div",
      { class: "market-detail-head" },
      markOfApp(entry.id, "lg", entry.name),
      h("h2", { class: "market-detail-name" }, entry.name),
    ),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row" },
        h(
          "div",
          { class: "settings-row-label" },
          h("p", {}, signerLine(listing, language)),
          h("p", {}, facts),
          state === "available" ? null : h("p", {}, parts.status),
          parts.ask,
        ),
        parts.actions,
        parts.trouble ? failureLine(parts.trouble) : null,
      ),
      parts.updates ?? null,
      // While the update's review is open, the notes are in it.
      inPart(parts.ask ? null : notesPart(listing, language)),
      entry.description
        ? part(official ? null : h("h3", {}, tr("publisherWords")), h("p", {}, entry.description))
        : null,
      groups.length
        ? part(
            h("h3", {}, tr("groups")),
            h("p", {}, groups.map((id) => groupText(language, id)).join(" · ")),
          )
        : null,
      allows.length
        ? part(h("h3", {}, tr("asks")), permissionList(allows, language))
        : part(h("p", {}, tr("nothing"))),
    ),
  );
}
