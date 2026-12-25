/**
 * Settings, Market (ADR 0107): every kind the markets offer (market.list), in groups by kind, each
 * row saying who stands behind it as the key the desk checked says (ADR 0865), with its licence and
 * version, and the release's bundle groups first in Apps. A name opens the entry's detail. Install
 * always asks first, saying what it would be allowed (or that it asks for nothing) and where an entry
 * that is not verified comes from, before app.install runs with the bundle the person reviewed
 * (ADR 0863); code that is not verified does not install. What the market installed can be removed
 * (app.remove), after a question too, and an app goes back to the version its update replaced
 * (app.go_back, ADR 0912) after one; its detail sets how it is updated (app.set_updates, ADR 0914).
 * A theme or a design system it installed is put in force from its
 * row, which says it is in use, and its remove (theme.remove) gives the desk back to the endue one
 * first (#158 finding 19).
 */
import type { BridgeClient, MarketListing, MarketProblem } from "@endue-ai/bridge";
import { CommandError } from "../commands";
import { failure } from "../failure";
import type { MarketChoice } from "../policies/app-tools";
import { h, render } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { marketControl, type Waiting } from "./market-control";
import { marketDetail } from "./market-detail";
import type { MarketTarget } from "./market-get";
import { groupInstaller } from "./market-group-install";
import { groupMatches, groupRow, groupsOf, hadGroup } from "./market-groups";
import { KINDS, type Kind, LOOKS } from "./market-looks";
import { problemsPart } from "./market-problems";
import { marketRow, nameKey } from "./market-row";
import { marketSearch } from "./market-search";
import { type Copy, HAD_GROUP, permissionText, say } from "./market-words";

export { permissionText };

const SCOPE = { permission: "app:manage" } as const;
export interface MarketOptions {
  bridge: BridgeClient;
  language: SettingsLanguage;
  /** Puts a theme or a design system in force; without it their rows only install. */
  commands?: { run(id: string, args?: unknown): Promise<unknown> };
  /** Where the theme and the design system in force are named. */
  settings?: { get<T>(key: string, fallback?: T): T };
}

export function mountMarket(options: MarketOptions): {
  el: HTMLElement;
  ready: Promise<void>;
  idle(): Promise<void>;
  requestInstall(choice: MarketChoice): Promise<{ id: string; installed: boolean }>;
  /** Shows an entry's detail or a group's row, or says the markets do not offer it (#1838). */
  show(target: MarketTarget): Promise<void>;
  dispose(): void;
} {
  const { bridge, language, commands, settings } = options;
  const tr = (key: Copy) => say(language, key);
  const el = h("div", { class: "settings-panel-body settings-market" });
  const body = h("div", { class: "market-body" });
  // Search narrows the rows by name, publisher, description or id, and the groups by name (CT-14);
  // it is drawn once, to keep focus.
  const find = h("input", {
    type: "search",
    class: "input desk-search market-find",
    placeholder: tr("find"),
    "aria-label": tr("find"),
    onInput: () => {
      notice = undefined;
      finder.ask(find.value);
      draw();
    },
  }) as HTMLInputElement;
  el.append(find, body);
  // By what an app can do, the core ranking (ADR 0916); the letters until it answers.
  const finder = marketSearch(bridge, language, () => disposed || draw());
  let entries: MarketListing[] = [];
  /** What the markets reported at the last read: drawn above the list (ADR 0915). */
  let problems: MarketProblem[] = [];
  /** Until the first answer, the list is loading; a failed read says why, apart from empty (CT-05). */
  let loaded = false;
  let failed: { error: unknown } | undefined;
  /** The entry whose detail is open, and the data-key of what opened it, for the focus to go back. */
  let opened: { id: string; from: string } | undefined;
  /** A line above the list: the id desk.market.get named is not offered. */
  let notice: string | undefined;
  /** The apps a desk had, as `show({ apps })` named them, for as long as the panel is (#1848). */
  let had: string[] = [];
  let review: Waiting | undefined;
  let disposed = false;
  const cancelReview = () => {
    review?.reject(new CommandError("cancelled", "Market installation was cancelled"));
    review = undefined;
  };

  async function load() {
    if (disposed) return;
    try {
      const listed = await bridge.call("market.list", { scope: SCOPE });
      ({ entries, problems = [] } = listed);
      failed = undefined;
    } catch (error) {
      failed = { error };
    }
    loaded = true;
    draw();
  }
  /** "Apps you had" while it has a listing (#1848), then the release's groups. */
  const groups = () => {
    const mine = hadGroup(had, entries);
    return [...(mine.apps.length ? [mine] : []), ...groupsOf(entries)];
  };
  /** The look an installed theme or design system row puts in force; none without the commands. */
  const lookOf = ({ entry, state }: MarketListing) =>
    commands && state !== "available" ? LOOKS[entry.kind] : undefined;
  const inUse = (listing: MarketListing) => {
    const look = LOOKS[listing.entry.kind];
    return (
      look !== undefined &&
      listing.state !== "available" &&
      settings?.get<string>(look.setting, "") === listing.entry.id
    );
  };
  // One question, one queue, the same buttons as Settings › Apps (ADR 0930).
  const control = marketControl({
    ...{ bridge, language, root: el, draw, load, inUse },
    look: lookOf,
    run: (id, args) => commands?.run(id, args) ?? Promise.resolve(),
    review: {
      take: () => {
        const waiting = review;
        review = undefined;
        return waiting;
      },
      drop: cancelReview,
    },
  });
  const { queue, partsOf } = control;
  // The release's groups install with one review, through the same queue (#1842).
  const bundles = groupInstaller({
    ...{ bridge, language, scope: SCOPE, root: el, queue, draw, groups },
    disposed: () => disposed,
  });
  const focusKey = (key: string) => {
    const found = el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    found?.scrollIntoView?.({ block: "nearest" });
    found?.focus();
  };
  const openDetail = (id: string, from: string) => {
    opened = { id, from };
    notice = undefined;
    draw();
    focusKey("market-back");
  };
  const back = () => {
    const from = opened?.from;
    opened = undefined;
    draw();
    if (from) focusKey(from);
  };
  /** The list: the release's groups first in Apps, then a row per entry, in groups by kind. */
  const list = () => {
    const wanted = find.value.trim().toLowerCase();
    const kept = ({ entry }: MarketListing) => entry.id === control.asking()?.id;
    const { shown, does } = finder.shown(entries, find.value, kept);
    const found = groups().filter((group) => groupMatches(group, wanted, language));
    const said = notice ? h("p", { class: "settings-footnote", role: "status" }, notice) : null;
    if (shown.length === 0 && found.length === 0)
      return [
        said,
        h(
          "p",
          { class: "settings-footnote" },
          say(language, "noMatch", { text: find.value.trim() }),
        ),
      ];
    const rows = (kind: Kind) => [
      ...(kind === "app"
        ? found.map((group) => groupRow(group, language, openDetail, bundles.parts(group)))
        : []),
      ...shown
        .filter((e) => e.entry.kind === kind)
        .map((listing) => {
          const parts = { ...partsOf(listing), does: does.get(listing.entry.id) };
          return marketRow(listing, parts, openDetail);
        }),
    ];
    return [
      said,
      ...KINDS.map((kind) => [kind, rows(kind)] as const)
        .filter(([, drawn]) => drawn.length > 0)
        .map(([kind, drawn]) =>
          h(
            "section",
            { class: "settings-group", "data-kind": kind },
            h("h2", {}, tr(kind === "design-system" ? "designSystem" : kind)),
            h("div", { class: "settings-group-rows" }, drawn),
          ),
        ),
    ];
  };
  function draw() {
    const detail = opened && entries.find(({ entry }) => entry.id === opened?.id);
    if (!detail) opened = undefined;
    find.hidden = entries.length === 0 || detail !== undefined;
    body.setAttribute("aria-busy", String(!loaded));
    render(body, () => {
      if (!loaded) return [h("p", { class: "settings-footnote" }, tr("loading"))];
      if (failed && entries.length === 0)
        return [failure({ title: tr("failed"), error: failed.error, retry: () => void load() })];
      const reported = problemsPart(problems, language);
      if (entries.length === 0)
        return [reported, h("p", { class: "settings-footnote" }, tr("empty"))];
      if (detail) return [marketDetail(detail, partsOf(detail), back)];
      return [reported, ...list()];
    });
  }
  draw();
  const ready = load();
  control.after(ready);
  return {
    el,
    ready,
    idle: () => control.idle(),
    async requestInstall({ kind, id }) {
      await control.idle();
      if (disposed) throw new CommandError("cancelled", "Market installation was cancelled");
      if (control.asking())
        throw new CommandError("failed", "Finish the current market review first");
      const listing = entries.find(({ entry }) => entry.id === id && entry.kind === kind);
      if (!listing) throw new CommandError("failed", `${id} was not found in the ${kind} market`);
      if (listing.state === "installed") return { id, installed: true };
      if (listing.needs)
        throw new CommandError("failed", `${id} needs endue ${listing.needs} or later`);
      if (kind === "app" && !listing.verified)
        throw new CommandError("failed", "Code installs only from the verified endue market");
      return new Promise((resolve, reject) => {
        review = { resolve, reject };
        // The question is drawn where the person is: in this entry's detail, else in its row.
        if (opened?.id !== id) opened = undefined;
        control.question(listing, "install");
      });
    },
    async show({ app, group: named, apps, wait }) {
      await control.idle();
      if (disposed) return;
      bundles.release(); // A new show answers whoever waited on the review it replaces.
      find.value = "";
      notice = undefined;
      // The apps a desk had: their group's review, or a line when the release lists none of them.
      if (apps) had = [...apps];
      const group = apps && app === undefined && named === undefined ? HAD_GROUP : named;
      const listing =
        entries.find(({ entry }) => entry.id === app && entry.kind === "app") ??
        entries.find(({ entry }) => entry.id === app);
      if (listing) return openDetail(listing.entry.id, nameKey(listing.entry.id));
      opened = undefined;
      const known = group !== undefined && groups().some(({ id }) => id === group);
      const missing = app ?? (known || group === HAD_GROUP ? undefined : group);
      if (missing !== undefined) notice = say(language, "notOffered", { id: missing });
      else if (group === HAD_GROUP && !known && !failed) notice = say(language, "hadNone");
      draw();
      // A group with an app to install lands on its review; it installs nothing by itself.
      const settled = known ? bundles.offer(group) : undefined;
      if (known && !settled)
        el.querySelector<HTMLElement>(`[data-group="${CSS.escape(group)}"] button`)?.focus();
      if (wait) await settled;
    },
    dispose: () => {
      disposed = true;
      cancelReview();
      bundles.release(true);
      el.remove();
    },
  };
}
