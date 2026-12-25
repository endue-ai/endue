/**
 * A market row's buttons (ADR 0107): Install or Update first, the one primary; Use for a theme or a
 * design system not in force; Go back to the version an update replaced, when the desk keeps one
 * (ADR 0912); Remove for what the market installed. While the row's question is open its buttons are
 * the question's, and while its work runs it says so.
 */
import type { MarketListing } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import type { AskMode } from "./market-ask";
import { say } from "./market-words";

export interface ActionDeps {
  language: SettingsLanguage;
  /** Whether the row's question is open now. */
  asking(listing: MarketListing): boolean;
  busy(listing: MarketListing): boolean;
  askFor(listing: MarketListing, mode: AskMode): void;
  /** The look a theme or design system row would put in force, when the panel can. */
  look(listing: MarketListing): boolean;
  inUse(listing: MarketListing): boolean;
  use(listing: MarketListing): void;
}

export function marketActions(listing: MarketListing, deps: ActionDeps): HTMLElement {
  const tr = (key: Parameters<typeof say>[1], vars?: Record<string, string>) =>
    say(deps.language, key, vars);
  const { entry, state, verified, needs, previous } = listing;
  if (deps.asking(listing)) return h("div", { class: "connection-actions" });
  if (deps.busy(listing))
    return h("div", { class: "connection-actions" }, h("span", { role: "status" }, tr("working")));
  const blocked = entry.kind === "app" && !verified;
  const buttons: HTMLElement[] = [];
  if (state !== "installed" && needs === undefined) {
    const label = state === "update" ? tr("update") : tr("install");
    buttons.push(
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-primary",
          disabled: blocked,
          title: blocked ? tr("code") : undefined,
          onClick: () => deps.askFor(listing, "install"),
        },
        label,
      ),
    );
  }
  const look = deps.look(listing);
  if (look && !deps.inUse(listing))
    buttons.push(
      h(
        "button",
        {
          type: "button",
          // One primary per row: Update or Install comes first, Use is outlined beside it (CT-13).
          class: `btn btn-xs ${buttons.length ? "btn-outline" : "btn-primary"}`,
          onClick: () => deps.use(listing),
        },
        tr("use"),
      ),
    );
  if (previous !== undefined && state !== "available")
    buttons.push(
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          "data-action": "go-back",
          onClick: () => deps.askFor(listing, "back"),
        },
        tr("goBackTo", { version: previous }),
      ),
    );
  const removable =
    look || (state !== "available" && entry.kind !== "theme" && entry.kind !== "design-system");
  if (removable)
    buttons.push(
      h(
        "button",
        {
          type: "button",
          class: "btn btn-xs btn-outline",
          onClick: () => deps.askFor(listing, "remove"),
        },
        tr("remove"),
      ),
    );
  return h("div", { class: "connection-actions" }, buttons);
}
