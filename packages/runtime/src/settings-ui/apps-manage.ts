/**
 * Settings › Apps, the one screen that manages apps (ADR 0930). Its first group lists every installed
 * app by name, each row saying where it came from, its version, an update its market offers and why
 * it is off, with its switch (app.setEnabled; a failure says why under the row). A name opens the app's
 * detail (apps-detail.ts): when and why its version came, what it may do, and Settings › Market's own
 * Update, Go back, Remove and Updates choice through the same control (market-control.ts). Eris's
 * tools and every enabled app's settings follow (declared.ts). While an update waits, Update all
 * comes first (apps-update-all.ts, ADR 0933). It draws from the hub's app list, which the core's
 * app.changed keeps current, and reads market.list for what the markets offer.
 */
import type { AppInfo, BridgeClient, Grant, MarketListing } from "@endue-ai/bridge";
import { windowTitle } from "../app-title-messages";
import { type ErrorPanel, failureLine } from "../failure";
import type { PolicyHub } from "../hub";
import { markOfApp } from "../shell/app-icons";
import { h, render } from "../shell/dom";
import { appDetail, type DetailParts } from "./apps-detail";
import { lineText, notTurned, originOf, said } from "./apps-facts";
import { publishControl } from "./apps-publish";
import { updateAll } from "./apps-update-all";
import { appSettings, type DeclaredDeps } from "./declared";
import { marketControl } from "./market-control";

const SCOPE = { permission: "app:manage" } as const;
const PERMISSIONS = { permission: "perm:manage" } as const;

export interface AppsOptions extends DeclaredDeps {
  bridge: Pick<BridgeClient, "call" | "onEvent">;
  /** Runs the desk's commands: Export… and Submit… need them (ADR 0967). */
  commands?: { run(id: string, args?: unknown): Promise<unknown> };
  hub: DeclaredDeps["hub"] & Pick<PolicyHub, "onPolicy">;
}

export interface AppsPane {
  el: HTMLElement;
  /** The first read of what the markets offer. */
  ready: Promise<void>;
  /** Resolves once the work queued (an update, a go back, a remove) is done. */
  idle(): Promise<void>;
  dispose(): void;
}

/** The data-key of an app's name, for the focus to come back to it from the detail. */
export const appNameKey = (id: string) => `apps-name-${id}`;

export function mountApps(options: AppsOptions): AppsPane {
  const { bridge, hub, language } = options;
  const el = h("div", { class: "settings-panel-body settings-apps" });
  const installed = h("div", { class: "apps-installed" });
  const offered = h("div", { class: "apps-options" });
  el.append(installed, offered);
  let listings: MarketListing[] = [];
  /** The app whose detail is open, and the data-key of what opened it. */
  let opened: { id: string; from: string } | undefined;
  /** The opened app's grants, or why they could not be read; undefined while they are read. */
  let grants: Grant[] | { error: unknown } | undefined;
  /** The app whose remove question is open, for one no market lists. */
  let removing: string | undefined;
  /** The made app whose review was asked for again, and what came of it (ADR 0949). */
  let reviewed: { id: string; busy: boolean; asked?: boolean; trouble?: ErrorPanel } | undefined;
  /** The apps whose switch did not go through, until it is tried again. */
  const unturned = new Map<string, ErrorPanel>();
  let disposed = false;
  const name = (app: AppInfo) => windowTitle(app);

  const readGrants = async (id: string) => {
    const read = await bridge.call("perm.list", { caller: id, scope: PERMISSIONS }).then(
      (listed) => listed.grants.map((held) => held.grant),
      (error: unknown) => ({ error }),
    );
    if (opened?.id === id) grants = read;
  };
  async function load() {
    try {
      ({ entries: listings } = await bridge.call("market.list", { scope: SCOPE }));
    } catch {
      listings = [];
    }
    if (opened) await readGrants(opened.id);
    draw();
  }
  const control = marketControl({ bridge, language, root: el, draw, load });
  const { commands } = options;
  const publish =
    commands && publishControl({ bridge, commands, settings: hub.settings, language, draw });
  const updates = updateAll({
    bridge,
    language,
    root: el,
    draw,
    listings: () => listings,
    name: ({ entry }) => {
      const found = hub.apps.find(({ id }) => id === entry.id);
      return found ? name(found) : entry.name;
    },
    queue: (id, work) => control.queue(id, work),
  });

  const focusKey = (key: string) => {
    const found = el.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    found?.scrollIntoView?.({ block: "nearest" });
    found?.focus();
  };
  const focusedKey = () => {
    const active = el.ownerDocument.activeElement;
    return active instanceof HTMLElement && el.contains(active) ? active.dataset.key : undefined;
  };

  const toggle = async (app: AppInfo, on: boolean, box: HTMLInputElement) => {
    unturned.delete(app.id);
    try {
      await bridge.call("app.setEnabled", { app: app.id, enabled: on, scope: SCOPE });
    } catch (error) {
      box.checked = !on;
      unturned.set(app.id, notTurned(error, { name: name(app), on }, language));
      draw();
    }
  };
  /** The app's switch; one that did not load cannot be turned on until it does. */
  const turn = (app: AppInfo) => {
    const box = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": said(language, "switch", { name: name(app) }),
      "data-key": `apps-switch-${app.id}`,
      onChange: () => void toggle(app, box.checked, box),
    }) as HTMLInputElement;
    box.checked = app.enabled;
    box.disabled = app.status !== "ready";
    return box;
  };
  /** Its market's listing, when it came from one: never the installer's app, nor a look. */
  const listingOf = (app: AppInfo) => {
    const origin = originOf(app);
    if (origin !== "market" && origin !== "official") return undefined;
    return listings.find(
      ({ entry, state }) =>
        entry.id === app.id &&
        state !== "available" &&
        entry.kind !== "theme" &&
        entry.kind !== "design-system",
    );
  };
  /** The remove of a made app, or of a market app its market no longer lists. */
  const removeOf = (app: AppInfo): DetailParts["remove"] => {
    const origin = originOf(app);
    const unlisted = (origin === "market" || origin === "official") && !listingOf(app);
    if (origin !== "made" && !unlisted) return undefined;
    return {
      asking: removing === app.id,
      busy: control.busy(app.id),
      trouble: control.trouble(app.id),
      ask: () => {
        removing = app.id;
        draw();
        el.querySelector<HTMLButtonElement>(".market-ask button:last-child")?.focus();
      },
      yes: () => {
        removing = undefined;
        void control.queue(app.id, () => bridge.call("app.remove", { app: app.id, scope: SCOPE }));
      },
      no: () => {
        removing = undefined;
        draw();
        focusKey("apps-back");
      },
    };
  };

  /** A made app's review, when it declares what it may reach: app.review shows it again. */
  const reviewOf = (app: AppInfo): DetailParts["review"] => {
    if (originOf(app) !== "made" || !app.manifest?.permissions?.length) return undefined;
    const now = reviewed?.id === app.id ? reviewed : undefined;
    const ask = async () => {
      reviewed = { id: app.id, busy: true };
      draw();
      try {
        const { asked } = await bridge.call("app.review", { app: app.id, scope: SCOPE });
        reviewed = { id: app.id, busy: false, asked };
      } catch (error) {
        const title = said(language, "reviewFailed", { name: name(app) });
        reviewed = { id: app.id, busy: false, trouble: { title, error } };
      }
      draw();
    };
    return {
      busy: now?.busy ?? false,
      ...(now?.asked !== undefined ? { asked: now.asked } : {}),
      ...(now?.trouble ? { trouble: now.trouble } : {}),
      ask: () => void ask(),
    };
  };

  const openDetail = (id: string, from: string) => {
    opened = { id, from };
    removing = undefined;
    reviewed = undefined;
    grants = undefined;
    publish?.reset();
    draw();
    focusKey("apps-back");
    void readGrants(id).then(() => disposed || opened?.id !== id || draw());
  };
  const back = () => {
    const from = opened?.from;
    opened = undefined;
    draw();
    if (from) focusKey(from);
  };

  const row = (app: AppInfo) => {
    const trouble = unturned.get(app.id);
    return h(
      "div",
      { class: "settings-row", "data-app-row": app.id },
      markOfApp(app.id, "md", name(app)),
      h(
        "div",
        { class: "settings-row-label" },
        h(
          "button",
          {
            type: "button",
            class: "btn market-name",
            "data-key": appNameKey(app.id),
            onClick: () => openDetail(app.id, appNameKey(app.id)),
          },
          name(app),
        ),
        h("p", {}, lineText(app, listingOf(app), language)),
      ),
      turn(app),
      trouble ? failureLine(trouble) : null,
    );
  };
  /** Every installed app by name; the window's search narrows them when it names any. */
  const list = () => {
    const words = (options.query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const text = (app: AppInfo) =>
      `${name(app)} ${app.id} ${lineText(app, listingOf(app), language)}`.toLowerCase();
    const sorted = [...hub.apps].sort((a, b) => name(a).localeCompare(name(b), language));
    const matching = sorted.filter((app) => words.every((word) => text(app).includes(word)));
    const shown = matching.length ? matching : sorted;
    return h(
      "section",
      { class: "settings-group", "data-group": "installed" },
      h("h3", {}, said(language, "title")),
      h("div", { class: "settings-group-rows" }, shown.map(row)),
    );
  };
  const detail = (app: AppInfo) => {
    const listing = listingOf(app);
    return appDetail(app, {
      language,
      name: name(app),
      turn: turn(app),
      unturned: unturned.get(app.id),
      market: listing && { listing, parts: control.partsOf(listing) },
      remove: removeOf(app),
      review: reviewOf(app),
      publish: publish?.partsOf(app, name(app)),
      grants,
      reread: () => void readGrants(app.id).then(() => draw()),
      back,
    });
  };
  function draw() {
    if (disposed) return;
    const app = opened && hub.apps.find(({ id }) => id === opened?.id);
    if (!app) opened = undefined;
    offered.hidden = app !== undefined;
    const key = focusedKey();
    render(installed, () => (app ? [detail(app)] : [updates.part(), list()]));
    if (key && !el.ownerDocument.activeElement?.closest?.(".settings-apps")) focusKey(key);
  }
  const drawOptions = () =>
    render(offered, () => [appSettings({ ...options, query: options.query })]);

  draw();
  drawOptions();
  // An app turned on, off, installed or removed: the hub has the core's list again.
  const offPolicy = hub.onPolicy(() => {
    draw();
    drawOptions();
  });
  const ready = load();
  control.after(ready);
  return {
    el,
    ready,
    idle: () => control.idle(),
    dispose: () => {
      disposed = true;
      offPolicy();
      el.remove();
    },
  };
}
