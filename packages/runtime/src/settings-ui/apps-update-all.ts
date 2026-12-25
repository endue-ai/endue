/**
 * Settings › Apps' Update all (ADR 0933). While an update waits, a row above the installed apps says
 * how many and offers one button; it names the apps left out because the person pinned them or
 * their market is not verified. It updates by Eris's plan (`apps-update.ts`, ADR 0929): what asks
 * for nothing new goes at once. What asks for more comes first in one review: each app ticked, with
 * its versions, what it would newly allow and the market's notes; an untick leaves that app out and
 * Cancel installs nothing. Update installs the rest one after another in the panel's queue, each
 * pinned to the bundle and permissions it was shown with, after one fresh read of the listings: an
 * app whose bundle changed since is left out and named. The row says which app is coming and, at
 * the end, what was updated; under it the kit's panel says each app that was not and why, or that
 * the markets could not be read again, when nothing is installed. Everything a listing wrote is set
 * as text.
 */
import type { BridgeClient, MarketListing } from "@endue-ai/bridge";
import {
  installUpdate,
  planUpdates,
  type Shown,
  shownOf,
  UPDATE_SCOPE,
  type UpdatePlan,
} from "../apps-update";
import { type ErrorPanel, failureLine } from "../failure";
import { h } from "../shell/dom";
import { said } from "./apps-facts";
import type { SettingsLanguage } from "./copy";
import { permissionList } from "./market-ask";
import { notesPart, SHORT } from "./market-notes";
import { notInstalled, say } from "./market-words";

/** The data-key of the button, for the focus to come back to it. */
export const UPDATE_ALL_KEY = "apps-update-all";
/** The queue's id for the whole run. */
const RUN = "apps-update-all";

export interface UpdateAllDeps {
  bridge: Pick<BridgeClient, "call">;
  language: SettingsLanguage;
  /** The listings the panel read last. */
  listings(): readonly MarketListing[];
  /** The name the panel shows for an app. */
  name(listing: MarketListing): string;
  /** The panel's queue: work runs after what was queued, and the panel reads the listings after. */
  queue(id: string, work: () => Promise<unknown>): Promise<void>;
  draw(): void;
  /** Where the part is drawn, for the focus. */
  root: HTMLElement;
}

export interface UpdateAll {
  /** The row, the review or the run's line; nothing while no update waits and nothing was said. */
  part(): HTMLElement | null;
}

interface Chosen {
  listing: MarketListing;
  shown: Shown;
}

export function updateAll(deps: UpdateAllDeps): UpdateAll {
  const { bridge, language } = deps;
  /** The review of the updates that ask for more, each ticked or not, and the quiet ones beside. */
  let review: { asking: Array<Chosen & { ticked: boolean }>; quiet: Chosen[] } | undefined;
  /** Which app the run is on, while it runs. */
  let coming: string | undefined;
  /** What the last run said: what it updated, and what did not go through. */
  let told: { done?: string; troubles: ErrorPanel[] } | undefined;
  const chosen = (listing: MarketListing): Chosen => ({ listing, shown: shownOf(listing) });
  const names = (listings: MarketListing[]) => listings.map(deps.name).join(", ");

  const focus = (selector: string) => {
    deps.draw();
    deps.root.querySelector<HTMLElement>(selector)?.focus();
  };
  const run = (apps: Chosen[]) => {
    review = undefined;
    told = undefined;
    void deps.queue(RUN, async () => {
      let entries: MarketListing[];
      try {
        ({ entries } = await bridge.call("market.list", { scope: UPDATE_SCOPE }));
      } catch (error) {
        // Nothing is installed without the fresh read; the row says why, as Market's list does.
        told = { troubles: [{ title: say(language, "failed"), error }] };
        return;
      }
      const updated: string[] = [];
      const troubles: ErrorPanel[] = [];
      for (const [index, { listing, shown }] of apps.entries()) {
        const name = deps.name(listing);
        const count = String(apps.length);
        coming = said(language, "updateAllRunning", { name, done: String(index + 1), count });
        deps.draw();
        const now = entries.find(
          (l) => l.entry.id === listing.entry.id && l.market === listing.market,
        );
        if (now?.state !== "update" || now.entry.sha256 !== shown.sha256) {
          troubles.push({ text: said(language, "updateAllChanged", { name }), tone: "warning" });
          continue;
        }
        try {
          await installUpdate(bridge, now, { shown });
          updated.push(name);
        } catch (error) {
          const title = said(language, "updateAllFailed", { name });
          troubles.push(notInstalled(error, name, language, title));
        }
      }
      coming = undefined;
      const done = updated.length
        ? said(language, "updateAllDone", { names: updated.join(", ") })
        : undefined;
      told = { done, troubles };
    });
  };
  const start = (plan: UpdatePlan) => {
    if (plan.asking.length === 0) return run(plan.quiet.map(chosen));
    review = {
      asking: plan.asking.map((listing) => ({ ...chosen(listing), ticked: true })),
      quiet: plan.quiet.map(chosen),
    };
    focus('[data-key="apps-update-cancel"]');
  };
  const cancel = () => {
    review = undefined;
    focus(`[data-key="${UPDATE_ALL_KEY}"]`);
  };

  const leftOut = (plan: UpdatePlan) => [
    plan.pinned.length ? said(language, "updateAllPinned", { names: names(plan.pinned) }) : null,
    plan.unverified.length
      ? said(language, "updateAllUnverified", { names: names(plan.unverified) })
      : null,
  ];
  const reviewed = (open: NonNullable<typeof review>) => {
    const going = open.quiet.length + open.asking.filter((a) => a.ticked).length;
    const app = (one: Chosen & { ticked: boolean }) => {
      const { listing } = one;
      const box = h("input", {
        type: "checkbox",
        class: "desk-check",
        "data-update": listing.entry.id,
        "data-key": `apps-update-${listing.entry.id}`,
        onChange: () => {
          one.ticked = box.checked;
          deps.draw();
        },
      }) as HTMLInputElement;
      box.checked = one.ticked;
      const versions = `${listing.installed ?? ""} → ${listing.entry.version}`;
      return h(
        "li",
        { "data-app": listing.entry.id },
        h(
          "label",
          {},
          box,
          h("span", { class: "market-name" }, deps.name(listing)),
          ` ${versions}`,
        ),
        h("p", {}, said(language, "updateAllAlso")),
        permissionList(listing.added, language),
        notesPart(listing, language, SHORT),
      );
    };
    return h(
      "div",
      { class: "market-ask apps-update-review", role: "alertdialog" },
      h("p", {}, said(language, "updateAllAsk")),
      h("ul", { class: "market-group-list" }, open.asking.map(app)),
      open.quiet.length
        ? h("p", {}, said(language, "updateAllQuiet", { count: String(open.quiet.length) }))
        : null,
      h(
        "div",
        { class: "connection-actions" },
        h(
          "button",
          {
            type: "button",
            class: "btn btn-xs btn-primary",
            "data-key": "apps-update-go",
            disabled: going === 0,
            onClick: () =>
              run([
                ...open.quiet,
                ...open.asking
                  .filter((a) => a.ticked)
                  .map(({ listing, shown }) => ({ listing, shown })),
              ]),
          },
          said(language, "updateAllGo", { count: String(going) }),
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn-xs btn-outline",
            "data-key": "apps-update-cancel",
            onClick: cancel,
          },
          say(language, "cancel"),
        ),
      ),
    );
  };

  const part = () => {
    const plan = planUpdates(deps.listings());
    const waiting = plan.quiet.length + plan.asking.length;
    const out = leftOut(plan).filter((line): line is string => line !== null);
    if (!coming && !review && !told && waiting === 0 && out.length === 0) return null;
    const label = coming
      ? h("p", { role: "status" }, coming)
      : waiting
        ? h("span", {}, said(language, "updateAllLine", { count: String(waiting) }))
        : null;
    return h(
      "section",
      { class: "settings-group", "data-group": "update-all" },
      h(
        "div",
        { class: "settings-row" },
        h(
          "div",
          { class: "settings-row-label" },
          label,
          ...out.map((line) => h("p", {}, line)),
          told?.done ? h("p", { role: "status" }, told.done) : null,
          review ? reviewed(review) : null,
        ),
        coming || review || waiting === 0
          ? null
          : h(
              "button",
              {
                type: "button",
                class: "btn btn-xs btn-primary",
                "data-key": UPDATE_ALL_KEY,
                onClick: () => start(plan),
              },
              said(language, "updateAll"),
            ),
        ...(told?.troubles ?? []).map(failureLine),
      ),
    );
  };
  return { part };
}
