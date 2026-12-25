/**
 * The review before a bundle group of the release installs (ADR 0865, #1842): the group's name, each
 * app it would add with its name, signer line, size and what installing it allows (or that it asks
 * for nothing), the apps already installed as installed, the total size, and "Install {n} apps" and
 * Cancel, Cancel last for the focus. "Apps you had" asks with its own line (#1848). What it shows is captured when it opens and is exactly what the
 * approval covers: the apps, their bundles (`sha256`) and their permissions. Everything a listing
 * wrote is set as text.
 */
import type { MarketListing, Permission } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { type AskChoices, permissionList } from "./market-ask";
import type { MarketGroup } from "./market-groups";
import { signerLine } from "./market-signer";
import { groupText, HAD_GROUP, say, sizeText } from "./market-words";

/** One app as the review showed it. */
export interface ShownApp {
  id: string;
  market: string;
  name: string;
  /** The bundle the review showed: `app.install`'s pin (ADR 0863). */
  sha256: string;
  size: number;
  /** What the review said installing it allows: `app.install`'s `accept`. */
  permissions: Permission[];
  /** The listing as it was, for its signer line. */
  listing: MarketListing;
}

export interface GroupReview {
  group: string;
  /** The apps not installed, in the list's order: what one approval installs. */
  apps: ShownApp[];
  /** The apps already installed, listed as such and not installed again. */
  installed: Array<{ id: string; name: string }>;
}

/** What the review shows, captured from the listings the row reads when it opens. */
export function reviewOf(group: MarketGroup): GroupReview {
  const shown = structuredClone(group.apps);
  return {
    group: group.id,
    apps: shown
      .filter(({ signer, state }) => signer === "release" && state === "available")
      .map((listing) => ({
        id: listing.entry.id,
        market: listing.market,
        name: listing.entry.name,
        sha256: listing.entry.sha256,
        size: listing.entry.size,
        permissions: listing.entry.permissions ?? listing.added,
        listing,
      })),
    installed: shown
      .filter(({ state }) => state !== "available")
      .map(({ entry }) => ({ id: entry.id, name: entry.name })),
  };
}

/** The bytes of the apps a review installs. */
export const totalOf = (apps: ShownApp[]) => apps.reduce((total, { size }) => total + size, 0);

export function groupReview(
  review: GroupReview,
  language: SettingsLanguage,
  { yes, cancel }: AskChoices,
): HTMLElement {
  const said =
    review.group === HAD_GROUP
      ? say(language, "hadAsk")
      : say(language, "groupAsk", { group: groupText(language, review.group) });
  const key = `market-group-${review.group}`;
  return h(
    "div",
    { class: "market-ask market-group-review", role: "alertdialog", "aria-label": said },
    h("p", {}, said),
    h(
      "ul",
      { class: "market-group-list" },
      review.apps.map((app) =>
        h(
          "li",
          { "data-app": app.id },
          h(
            "p",
            {},
            h("span", { class: "market-group-app" }, app.name),
            " · ",
            signerLine(app.listing, language),
            ` · ${sizeText(app.size, language)}`,
          ),
          app.permissions.length
            ? permissionList(app.permissions, language)
            : h("p", {}, say(language, "nothing")),
        ),
      ),
      review.installed.map(({ id, name }) =>
        h(
          "li",
          { "data-app": id },
          h(
            "p",
            {},
            h("span", { class: "market-group-app" }, name),
            ` · ${say(language, "installed")}`,
          ),
        ),
      ),
    ),
    h("p", {}, say(language, "groupDownload", { size: sizeText(totalOf(review.apps), language) })),
    h(
      "div",
      { class: "connection-actions" },
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-primary", "data-key": `${key}-yes`, onClick: yes },
        say(language, "groupInstallCount", { count: String(review.apps.length) }),
      ),
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-key": `${key}-cancel`,
          onClick: cancel,
        },
        say(language, "cancel"),
      ),
    ),
  );
}
