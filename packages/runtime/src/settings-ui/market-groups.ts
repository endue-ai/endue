/**
 * The bundle groups of the desk's release in Settings › Market (ADR 0865): one row each, first in
 * Apps, with its apps by name, how many are installed and the size of those that are not. A group is
 * made only from listings the release signed (`signer: "release"`, ADR 0863); a listing without that
 * signer is in no group, whatever its `groups` or its `tags` say. Each app opens its own detail; the
 * row's Install, its review and its progress are `market-group-install.ts`'s (`parts`).
 */
import type { MarketListing } from "@endue-ai/bridge";
import { type Child, h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { groupText, HAD_GROUP, say, sizeText } from "./market-words";

export interface MarketGroup {
  id: string;
  apps: MarketListing[];
}

/** The release's groups in the order their first app is listed. */
export function groupsOf(entries: MarketListing[]): MarketGroup[] {
  const groups = new Map<string, MarketListing[]>();
  for (const listing of entries) {
    if (listing.signer !== "release") continue;
    for (const id of new Set(listing.groups ?? [])) {
      const apps = groups.get(id) ?? [];
      apps.push(listing);
      groups.set(id, apps);
    }
  }
  return [...groups].map(([id, apps]) => ({ id, apps }));
}

/**
 * "Apps you had" (#1848): for each id, in their order, the first listing the release signed of an
 * app; a market's or an unsigned listing of the id is never in it, and an id without one is left out.
 */
export function hadGroup(ids: readonly string[], entries: MarketListing[]): MarketGroup {
  const apps = [...new Set(ids)].flatMap((id) =>
    entries
      .filter((l) => l.entry.id === id && l.signer === "release" && l.entry.kind === "app")
      .slice(0, 1),
  );
  return { id: HAD_GROUP, apps };
}

/** Search finds a group by its name in the desk's language. */
export const groupMatches = (group: MarketGroup, wanted: string, language: SettingsLanguage) =>
  groupText(language, group.id).toLowerCase().includes(wanted);

/** The data-key of an app's button in a group's row, for the focus to come back to it. */
export const groupKey = (group: string, app: string) => `market-group-${group}-${app}`;

export function groupRow(
  group: MarketGroup,
  language: SettingsLanguage,
  open: (app: string, key: string) => void,
  parts: { inside: Child[]; actions: HTMLElement | null } = { inside: [], actions: null },
): HTMLElement {
  const installed = group.apps.filter(({ state }) => state !== "available").length;
  const download = group.apps
    .filter(({ state }) => state === "available")
    .reduce((total, { entry }) => total + entry.size, 0);
  const counted = say(language, "groupInstalled", {
    installed: String(installed),
    count: String(group.apps.length),
  });
  return h(
    "div",
    { class: "settings-row market-group", "data-group": group.id },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, groupText(language, group.id)),
      h(
        "p",
        { class: "market-group-apps" },
        group.apps.map(({ entry }) =>
          h(
            "button",
            {
              type: "button",
              class: "btn market-name",
              "data-key": groupKey(group.id, entry.id),
              onClick: () => open(entry.id, groupKey(group.id, entry.id)),
            },
            entry.name,
          ),
        ),
      ),
      h(
        "p",
        {},
        download > 0
          ? `${counted} · ${say(language, "groupDownload", { size: sizeText(download, language) })}`
          : counted,
      ),
      parts.inside,
    ),
    parts.actions,
  );
}
