/**
 * Settings, Market (ADR 0107): every kind the markets offer (market.list), in groups by kind, each
 * with its publisher, licence, version and whether it comes from the endue index. Install always
 * asks first, saying what it would be allowed (or that it asks for nothing) and where an entry that
 * is not verified comes from, before app.install runs; code that is not verified does not install.
 * What the market installed can be removed (app.remove), after a question too. A theme or a design
 * system it installed is put in force from its row, which says it is in use, and its remove
 * (theme.remove) gives the desk back to the endue one first (#158 finding 19).
 */
import {
  BridgeCallError,
  type BridgeClient,
  type MarketListing,
  type Permission,
} from "@endue-ai/bridge";
import { CommandError } from "../commands";
import type { MarketChoice } from "../policies/app-tools";
import { h, render } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { type Copy, hostOf, permissionText, say } from "./market-words";

export { permissionText };

const SCOPE = { permission: "app:manage" } as const;
const LOOK_SCOPE = { permission: "theme:manage" } as const;
type Kind = MarketListing["entry"]["kind"];
const KINDS: Kind[] = ["view", "pack", "app", "theme", "design-system"];

/** How a look the market installed is put in force, read back and given up for the endue one. */
interface Look {
  setting: string;
  use: string;
  reset: string;
}
const LOOKS: Partial<Record<Kind, Look>> = {
  theme: { setting: "desk.theme.active", use: "desk.theme.use", reset: "desk.theme.default" },
  "design-system": {
    setting: "desk.design.active",
    use: "desk.design.use",
    reset: "desk.design.default",
  },
};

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
  dispose(): void;
} {
  const { bridge, language, commands, settings } = options;
  const tr = (key: Copy) => say(language, key);
  const el = h("div", { class: "settings-panel-body settings-market" });
  const body = h("div", { class: "market-body" });
  // Search narrows the rows by name, publisher or description (CT-14); it is drawn once, to keep focus.
  const find = h("input", {
    type: "search",
    class: "input market-find",
    placeholder: tr("find"),
    "aria-label": tr("find"),
    onInput: () => draw(),
  }) as HTMLInputElement;
  el.append(find, body);
  let entries: MarketListing[] = [];
  /** Until the first answer, the list is loading; a failed read says why, apart from empty (CT-05). */
  let loaded = false;
  let failed: string | null = null;
  /** Rows an install, an update or a remove is working on (CT-14). */
  const busy = new Set<string>();
  /** The entry whose question is open: to install it, or to remove it. */
  let asking: { id: string; remove: boolean } | undefined;
  let review:
    | { resolve(result: { id: string; installed: boolean }): void; reject(error: unknown): void }
    | undefined;
  const alerts = new Map<string, string>();
  let pending: Promise<void> = Promise.resolve();
  let disposed = false;
  const cancelReview = () => {
    review?.reject(new CommandError("cancelled", "Market installation was cancelled"));
    review = undefined;
  };

  async function load() {
    if (disposed) return;
    try {
      entries = (await bridge.call("market.list", { scope: SCOPE })).entries;
      failed = null;
    } catch (error) {
      failed =
        error instanceof Error ? error.message.replace(/^[a-z.]+: [a-z_]+: /, "") : String(error);
    }
    loaded = true;
    draw();
  }
  const queue = (id: string, work: () => Promise<unknown>) => {
    busy.add(id);
    draw();
    pending = pending.then(async () => {
      alerts.delete(id);
      try {
        await work();
      } catch (error) {
        // The core's own words, without the "app.install: invalid_params: " a call error starts with.
        const said = error instanceof Error ? error.message : String(error);
        alerts.set(
          id,
          error instanceof BridgeCallError ? said.replace(/^[a-z.]+: [a-z_]+: /, "") : said,
        );
      }
      busy.delete(id);
      await load();
    });
    return pending;
  };
  const run = (id: string, args?: unknown) => commands?.run(id, args) ?? Promise.resolve();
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
  const install = (listing: MarketListing) => {
    if (asking?.id !== listing.entry.id || asking.remove) return;
    const waiting = review;
    review = undefined;
    asking = undefined;
    const accept = listing.entry.permissions ?? listing.added;
    void queue(listing.entry.id, async () => {
      try {
        const { app } = await bridge.call("app.install", {
          id: listing.entry.id,
          market: listing.market,
          accept,
          scope: SCOPE,
        });
        waiting?.resolve({ id: app.id, installed: true });
      } catch (error) {
        waiting?.reject(error);
        throw error;
      }
    });
  };
  const remove = (listing: MarketListing) => {
    asking = undefined;
    const id = listing.entry.id;
    const look = lookOf(listing);
    const using = inUse(listing);
    void queue(id, async () => {
      if (!look) return bridge.call("app.remove", { app: id, scope: SCOPE });
      // The endue look takes over before the one in force goes.
      if (using) await run(look.reset);
      return bridge.call("theme.remove", { theme: id, scope: LOOK_SCOPE });
    });
  };
  const askFor = (listing: MarketListing, removing: boolean) => {
    cancelReview();
    asking = { id: listing.entry.id, remove: removing };
    draw();
  };
  const actions = (listing: MarketListing) => {
    const { entry, state, verified } = listing;
    // While its question is open, the question's own buttons are the row's.
    if (asking?.id === entry.id) return h("div", { class: "connection-actions" });
    if (busy.has(entry.id))
      return h(
        "div",
        { class: "connection-actions" },
        h("span", { role: "status" }, tr("working")),
      );
    const blocked = entry.kind === "app" && !verified;
    const buttons: HTMLElement[] = [];
    if (state !== "installed") {
      const label = state === "update" ? tr("update") : tr("install");
      buttons.push(
        h(
          "button",
          {
            type: "button",
            class: "btn btn-xs btn-primary",
            disabled: blocked,
            title: blocked ? tr("code") : undefined,
            onClick: () => askFor(listing, false),
          },
          label,
        ),
      );
    }
    const look = lookOf(listing);
    if (look && !inUse(listing))
      buttons.push(
        h(
          "button",
          {
            type: "button",
            // One primary per row: Update or Install comes first, Use is outlined beside it (CT-13).
            class: `btn btn-xs ${buttons.length ? "btn-outline" : "btn-primary"}`,
            onClick: () => void queue(entry.id, () => run(look.use, { id: entry.id })),
          },
          tr("use"),
        ),
      );
    const removable =
      look !== undefined ||
      (state !== "available" && entry.kind !== "theme" && entry.kind !== "design-system");
    if (removable)
      buttons.push(
        h(
          "button",
          { type: "button", class: "btn btn-xs btn-outline", onClick: () => askFor(listing, true) },
          tr("remove"),
        ),
      );
    return h("div", { class: "connection-actions" }, buttons);
  };
  /** The question before an install (what it would be allowed, where it comes from) or a remove. */
  const ask = (listing: MarketListing, removing: boolean) => {
    const { added, verified, market } = listing;
    const said = removing ? tr("removeAsk") : added.length ? tr("asks") : tr("nothing");
    const yes = removing ? tr("remove") : added.length ? tr("allow") : tr("install");
    return h(
      "div",
      { class: "market-ask", role: "alertdialog", "aria-label": said },
      h("p", {}, said),
      !removing && added.length
        ? h(
            "ul",
            {},
            added.map((p) => h("li", {}, permissionText(p, language))),
          )
        : null,
      !removing && !verified ? h("p", {}, `${tr("from")} ${hostOf(market)}`) : null,
      h(
        "div",
        { class: "connection-actions" },
        h(
          "button",
          {
            type: "button",
            class: `btn btn-xs ${removing ? "btn-danger" : "btn-primary"}`,
            onClick: () => (removing ? remove(listing) : install(listing)),
          },
          yes,
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn btn-xs btn-outline",
            onClick: () => {
              cancelReview();
              asking = undefined;
              draw();
            },
          },
          tr("cancel"),
        ),
      ),
    );
  };
  const card = (listing: MarketListing) => {
    const { entry, verified, state, installed } = listing;
    const status =
      (state === "installed"
        ? `${tr("installed")} ${installed ?? entry.version}`
        : state === "update"
          ? `${tr("installed")} ${installed ?? ""} → ${entry.version}`
          : entry.version) + (inUse(listing) ? ` · ${tr("inUse")}` : "");
    return h(
      "div",
      { class: "settings-row market-entry", "data-entry": entry.id },
      h(
        "div",
        { class: "settings-row-label" },
        h("span", {}, entry.name),
        h(
          "p",
          {},
          h(
            "b",
            { class: `market-badge${verified ? " verified" : ""}` },
            tr(verified ? "verified" : "unverified"),
          ),
          ` · ${entry.publisher} · ${entry.license} · ${status}`,
        ),
        entry.description ? h("p", {}, entry.description) : null,
        asking?.id === entry.id ? ask(listing, asking.remove) : null,
        alerts.has(entry.id)
          ? h("p", { class: "connection-alert", role: "alert" }, alerts.get(entry.id))
          : null,
      ),
      actions(listing),
    );
  };
  function draw() {
    find.hidden = entries.length === 0;
    body.setAttribute("aria-busy", String(!loaded));
    render(body, () => {
      if (!loaded) return [h("p", { class: "settings-footnote" }, tr("loading"))];
      if (failed !== null && entries.length === 0)
        return [
          h(
            "div",
            { class: "connection-alert", role: "alert" },
            h("p", {}, say(language, "failed", { reason: failed })),
            h(
              "button",
              { type: "button", class: "btn btn-xs btn-outline", onClick: () => void load() },
              tr("retry"),
            ),
          ),
        ];
      if (entries.length === 0) return [h("p", { class: "settings-footnote" }, tr("empty"))];
      const wanted = find.value.trim().toLowerCase();
      const shown = entries.filter(
        ({ entry }) =>
          entry.id === asking?.id ||
          [entry.name, entry.publisher, entry.description ?? ""].some((v) =>
            v.toLowerCase().includes(wanted),
          ),
      );
      if (shown.length === 0)
        return [
          h(
            "p",
            { class: "settings-footnote" },
            say(language, "noMatch", { text: find.value.trim() }),
          ),
        ];
      return KINDS.filter((kind) => shown.some((e) => e.entry.kind === kind)).map((kind) =>
        h(
          "section",
          { class: "settings-group", "data-kind": kind },
          h("h2", {}, tr(kind === "design-system" ? "designSystem" : kind)),
          h(
            "div",
            { class: "settings-group-rows" },
            shown.filter((e) => e.entry.kind === kind).map(card),
          ),
        ),
      );
    });
  }
  draw();
  const ready = load();
  pending = ready;
  return {
    el,
    ready,
    idle: () => pending,
    async requestInstall({ kind, id }) {
      await pending;
      if (disposed) throw new CommandError("cancelled", "Market installation was cancelled");
      if (asking) throw new CommandError("failed", "Finish the current market review first");
      const listing = entries.find(({ entry }) => entry.id === id && entry.kind === kind);
      if (!listing) throw new CommandError("failed", `${id} was not found in the ${kind} market`);
      if (listing.state === "installed") return { id, installed: true };
      if (kind === "app" && !listing.verified)
        throw new CommandError("failed", "Code installs only from the verified endue market");
      return new Promise((resolve, reject) => {
        asking = { id, remove: false };
        review = { resolve, reject };
        draw();
        const question = el.querySelector<HTMLElement>(".market-ask");
        question?.scrollIntoView?.({ block: "nearest" });
        question?.querySelector<HTMLButtonElement>("button:last-child")?.focus();
      });
    },
    dispose: () => {
      disposed = true;
      cancelReview();
      el.remove();
    },
  };
}
