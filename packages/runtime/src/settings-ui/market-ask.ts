/**
 * The question before a market install (ADR 0107, ADR 0839): what installing it allows, in the words
 * a person reads (`permissionText`), or that it asks for nothing, and where an entry that is not
 * verified comes from; before a remove, that it can be installed again; before going back to the
 * version an update replaced (ADR 0912), that the one installed is not offered again until a newer
 * one. Before an update, the market's notes on its version (ADR 0933). The row and the detail draw
 * the same one, and its last button is Cancel, where the focus goes when it opens.
 */
import type { MarketListing, Permission } from "@endue-ai/bridge";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { notesPart } from "./market-notes";
import { hostOf, permissionText, say } from "./market-words";

/** What the question is before: an install (or an update), a remove or going back. */
export type AskMode = "install" | "remove" | "back";

export interface AskChoices {
  /** Allow (or Install, Remove, Go back). */
  yes(): void;
  cancel(): void;
}

/** What installing allows, as a list in the review's words. */
export const permissionList = (permissions: Permission[], language: SettingsLanguage) =>
  h(
    "ul",
    {},
    permissions.map((p) => h("li", {}, permissionText(p, language))),
  );

export function marketAsk(
  listing: MarketListing,
  mode: AskMode,
  language: SettingsLanguage,
  { yes, cancel }: AskChoices,
): HTMLElement {
  const { added, verified, market, installed, previous } = listing;
  const tr = (key: Parameters<typeof say>[1], vars?: Record<string, string>) =>
    say(language, key, vars);
  const removing = mode === "remove";
  const installing = mode === "install";
  const versions = { to: previous ?? "", from: installed ?? "" };
  const said =
    mode === "back"
      ? tr("goBackAsk", versions)
      : removing
        ? tr("removeAsk")
        : added.length
          ? tr("asks")
          : tr("nothing");
  const label =
    mode === "back"
      ? tr("goBack")
      : removing
        ? tr("remove")
        : added.length
          ? tr("allow")
          : tr("install");
  return h(
    "div",
    { class: "market-ask", role: "alertdialog", "aria-label": said },
    h("p", {}, said),
    installing && added.length ? permissionList(added, language) : null,
    installing && !verified ? h("p", {}, `${tr("from")} ${hostOf(market)}`) : null,
    installing ? notesPart(listing, language) : null,
    h(
      "div",
      { class: "connection-actions" },
      h(
        "button",
        {
          type: "button",
          class: `btn btn-xs ${removing ? "btn-danger" : "btn-primary"}`,
          onClick: yes,
        },
        label,
      ),
      h(
        "button",
        { type: "button", class: "btn btn-xs btn-outline", onClick: cancel },
        tr("cancel"),
      ),
    ),
  );
}
