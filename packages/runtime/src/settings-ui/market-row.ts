/**
 * One entry of Settings › Market as a row (ADR 0107, ADR 0865): its mark (ADR 0944), its name, which
 * opens its detail, the signer line in place of a badge, its licence and version (or what is
 * installed), the publisher's description, the open question, its buttons and, under them all, the
 * last failure. Everything the index wrote is set as text.
 */
import type { MarketListing } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine } from "../failure";
import { markOfApp } from "../shell/app-icons";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { signerLine } from "./market-signer";
import { say } from "./market-words";

/** What the panel gives a row and the detail alike. */
export interface EntryParts {
  language: SettingsLanguage;
  /** The version, or what is installed, and whether it is in use. */
  status: string;
  /** The open question, when it is this entry's. */
  ask: HTMLElement | null;
  /** The last install, update or remove's failure. */
  trouble: ErrorPanel | undefined;
  actions: HTMLElement;
  /** An installed market app's Updates choice, for its detail (ADR 0914). */
  updates?: HTMLElement | null;
  /** The titles of the commands a search's words met, the best first (ADR 0916). */
  does?: string[];
}

/** `title` without the app's `name` before its colon: "Clock: Find a meeting hour" says "Find a meeting hour". */
function withoutName(title: string, name: string): string {
  const prefix = title.slice(0, name.length);
  const rest = title.slice(name.length).match(/^\s*:\s*(.+)$/);
  return prefix.toLowerCase() === name.toLowerCase() && rest?.[1] ? rest[1] : title;
}

/**
 * The version, or what is installed and what an update brings, and whether it is in use; for an entry
 * this desk is too old for, the endue version it needs in place of what it would bring (ADR 0910).
 */
export function statusText(
  { entry, state, installed, needs }: MarketListing,
  using: boolean,
  language: SettingsLanguage,
): string {
  const was = say(language, "installed");
  const has = installed === undefined ? entry.version : `${was} ${installed}`;
  const status =
    state === "installed"
      ? `${was} ${installed ?? entry.version}`
      : needs !== undefined
        ? `${has} · ${say(language, "needs", { version: needs })}`
        : state === "update"
          ? `${was} ${installed ?? ""} → ${entry.version}`
          : entry.version;
  return using ? `${status} · ${say(language, "inUse")}` : status;
}

/** The data-key of an entry's name, for the focus to come back to it from the detail. */
export const nameKey = (id: string) => `market-name-${id}`;

export function marketRow(
  listing: MarketListing,
  parts: EntryParts,
  open: (id: string, key: string) => void,
): HTMLElement {
  const { entry } = listing;
  return h(
    "div",
    { class: "settings-row market-entry", "data-entry": entry.id },
    markOfApp(entry.id, "md", entry.name),
    h(
      "div",
      { class: "settings-row-label" },
      h(
        "button",
        {
          type: "button",
          class: "btn market-name",
          "data-key": nameKey(entry.id),
          onClick: () => open(entry.id, nameKey(entry.id)),
        },
        entry.name,
      ),
      h("p", {}, signerLine(listing, parts.language), ` · ${entry.license} · ${parts.status}`),
      entry.description ? h("p", {}, entry.description) : null,
      parts.does?.length
        ? h(
            "p",
            { class: "market-does" },
            say(parts.language, "does", {
              commands: parts.does.map((title) => withoutName(title, entry.name)).join(" · "),
            }),
          )
        : null,
      parts.ask,
    ),
    parts.actions,
    parts.trouble ? failureLine(parts.trouble) : null,
  );
}
