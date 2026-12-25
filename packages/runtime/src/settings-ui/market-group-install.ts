/**
 * Installing a bundle group of the release with one approval (ADR 0865, #1842). The group's review
 * (`market-group-review.ts`) captures the apps, bundles and permissions it shows; Install runs them
 * one at a time, in its order, through the panel's one queue, so no other install runs beside them.
 * Each run (Install, or Try again) reads the list again once, before its first app: an app installs
 * only while its listing is still the release's, still in the group, with the bundle and the
 * permissions the review showed, and `app.install` gets those as `sha256` and `accept`, so the
 * core refuses a bundle (its pin, ADR 0863) or a permission that changes after the comparison. The
 * list is not read again for every app: each read asks every market, and one that answers slowly
 * would hold up the whole group. An app that joined the group meanwhile is never installed. One
 * failure does not stop the others; Try again installs only the failed apps with the approval already
 * given, while the panel that showed the review is mounted. Stop and a closed panel let the app being
 * installed finish and start no more. The row says which app is coming, in one status line that
 * changes once per app, and a bar for the bytes of the apps done over the total. A review opened by
 * `offer` settles its promise once it is answered: Cancel, or the end of the run its Install started;
 * another review opening in its place, a new show, and the panel going away settle it too (#1845).
 */
import type { BridgeClient, MarketListing } from "@endue-ai/bridge";
import { type ErrorPanel, failureLine } from "../failure";
import { type Child, h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import {
  type GroupReview,
  groupReview,
  reviewOf,
  type ShownApp,
  totalOf,
} from "./market-group-review";
import type { MarketGroup } from "./market-groups";
import { type Copy, groupText, HAD_GROUP, notInstalled, say } from "./market-words";

export interface GroupInstallOptions {
  bridge: BridgeClient;
  language: SettingsLanguage;
  scope: { permission: "app:manage" };
  /** The panel, where the review's Cancel takes the focus. */
  root: HTMLElement;
  /** The groups the rows draw: "Apps you had" (#1848), then the release's. */
  groups(): MarketGroup[];
  /** The panel's one queue: work runs after what was queued before it. */
  queue(id: string, work: () => Promise<unknown>): Promise<void>;
  draw(): void;
  disposed(): boolean;
}

/** What a group's row adds: the review or the progress inside it, and its buttons. */
export interface GroupParts {
  inside: Child[];
  actions: HTMLElement;
}

/** One approval: the review it covers and how its apps went. */
interface Run {
  review: GroupReview;
  done: Set<string>;
  failed: Map<string, ErrorPanel>;
  running: boolean;
  stopping: boolean;
  /** The one status line, kept across redraws so it is heard once per app. */
  status: HTMLElement;
}

/** Permissions as a set of their serialized forms, keys sorted, order not counting. */
const serialized = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(serialized).join(",")}]`
    : value !== null && typeof value === "object"
      ? `{${Object.keys(value)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${serialized((value as Record<string, unknown>)[k])}`)
          .join(",")}}`
      : JSON.stringify(value);
const permissionSet = (permissions: unknown[]) => [...new Set(permissions.map(serialized))].sort();
const sameSet = (a: unknown[], b: unknown[]) =>
  permissionSet(a).join("\n") === permissionSet(b).join("\n");

/** The listing is still what the review showed for `app` in `group` ("Apps you had": its id). */
export function stillShown(listing: MarketListing | undefined, app: ShownApp, group: string) {
  return (
    listing !== undefined &&
    listing.signer === "release" &&
    listing.entry.kind === "app" &&
    (group === HAD_GROUP || (listing.groups ?? []).includes(group)) &&
    listing.entry.sha256 === app.sha256 &&
    sameSet(listing.entry.permissions ?? listing.added, app.permissions)
  );
}

export function groupInstaller(options: GroupInstallOptions) {
  const { bridge, language, scope, root, queue, draw, disposed } = options;
  const tr = (key: Copy, vars?: Record<string, string>) => say(language, key, vars);
  let reviewing: GroupReview | undefined;
  const runs = new Map<string, Run>();
  /** Who waits on the review open now, and on each run an offered review's Install started. */
  let waiter: (() => void) | undefined;
  const ending = new Set<() => void>();
  /** Settles the open review's waiter; with `all`, every run's waiter too (the panel is gone). */
  const release = (all = false) => {
    const waiting = waiter;
    waiter = undefined;
    waiting?.();
    if (!all) return;
    for (const end of ending) end();
    ending.clear();
  };
  const button = (label: string, key: string, primary: boolean, onClick: () => void) =>
    h(
      "button",
      {
        type: "button",
        class: `btn btn-xs ${primary ? "btn-primary" : "btn-outline"}`,
        "data-key": `market-group-${key}`,
        onClick,
      },
      label,
    );
  const said = (run: Run, text: string) => {
    if (run.status.textContent !== text) run.status.textContent = text;
  };
  const summary = (run: Run) => {
    const count = run.review.apps.length;
    return run.done.size === count
      ? tr("groupDone", { count: String(count) })
      : tr("groupInstalled", { installed: String(run.done.size), count: String(count) });
  };

  /**
   * Installs one app if its listing in `entries`, the list as the run read it, is still what the
   * review showed; else says it changed. What it answers is the failure to show.
   */
  async function installOne(
    run: Run,
    app: ShownApp,
    entries: MarketListing[],
  ): Promise<ErrorPanel | undefined> {
    const now = entries.find(({ entry, market }) => entry.id === app.id && market === app.market);
    if (!stillShown(now, app, run.review.group))
      return {
        title: tr("notInstalled", { name: app.name }),
        cause: tr("changed"),
        fix: tr("reviewAgain"),
      };
    if (now?.state !== "available") return undefined;
    await bridge.call("app.install", {
      id: app.id,
      market: app.market,
      accept: app.permissions,
      sha256: app.sha256,
      scope,
    });
    return undefined;
  }

  /** Runs `apps` of the approval one at a time, in the review's order, as one item of the queue. */
  function go(run: Run, asked: ShownApp[], then?: () => void) {
    let apps = asked;
    run.running = true;
    run.stopping = false;
    for (const { id } of apps) run.failed.delete(id);
    const ran = queue(`group:${run.review.group}`, async () => {
      // The list as it is now, read once for the run: without it nothing installs.
      let entries: MarketListing[] = [];
      try {
        ({ entries } = await bridge.call("market.list", { scope }));
      } catch (error) {
        for (const { id, name } of apps) run.failed.set(id, notInstalled(error, name, language));
        apps = [];
      }
      for (const app of apps) {
        if (run.stopping || disposed()) break;
        const current = String(run.done.size + run.failed.size + 1);
        const count = String(run.review.apps.length);
        said(run, tr("groupInstalling", { current, count, name: app.name }));
        draw();
        try {
          const failure = await installOne(run, app, entries);
          if (failure === undefined) run.done.add(app.id);
          else run.failed.set(app.id, failure);
        } catch (error) {
          run.failed.set(app.id, notInstalled(error, app.name, language));
        }
      }
      run.running = false;
      said(run, summary(run));
    });
    if (!then) return;
    ending.add(then);
    void ran.finally(() => {
      if (ending.delete(then)) then();
    });
  }

  const approve = () => {
    const review = reviewing;
    const then = waiter;
    reviewing = undefined;
    waiter = undefined;
    if (!review) return then?.();
    const status = h("p", { class: "market-group-status", role: "status" });
    const run: Run = {
      review,
      done: new Set(),
      failed: new Map(),
      running: false,
      stopping: false,
      status,
    };
    runs.set(review.group, run);
    go(run, review.apps, then);
  };

  /** Opens the group's review on what is drawn now, its Cancel focused. */
  const open = (group: MarketGroup) => {
    release();
    reviewing = reviewOf(group);
    draw();
    const asked = root.querySelector<HTMLElement>(
      `[data-group="${CSS.escape(group.id)}"] .market-group-review`,
    );
    asked?.scrollIntoView?.({ block: "nearest" });
    asked?.querySelector<HTMLButtonElement>("button:last-child")?.focus();
  };
  const installable = (group: MarketGroup) =>
    !runs.get(group.id)?.running &&
    group.apps.some(({ signer, state }) => signer === "release" && state === "available");

  function progress(run: Run, name: string): Child[] {
    const done = run.review.apps.filter(({ id }) => run.done.has(id));
    return [
      h("progress", {
        class: "desk-progress market-group-progress",
        value: String(totalOf(done)),
        max: String(Math.max(totalOf(run.review.apps), 1)),
        "aria-label": name,
      }),
      run.stopping ? h("p", {}, tr("groupStopping")) : null,
    ];
  }
  const failures = (run: Run) =>
    h(
      "ul",
      { class: "market-group-failed" },
      run.review.apps.map(({ id }) => {
        const failed = run.failed.get(id);
        return failed ? h("li", { "data-failed": id }, failureLine(failed)) : null;
      }),
    );

  return {
    /** The review, or the progress and what came of it, and the buttons of a group's row. */
    parts(group: MarketGroup): GroupParts {
      const actions = h("div", { class: "connection-actions" });
      if (reviewing?.group === group.id)
        return {
          inside: [
            groupReview(reviewing, language, {
              yes: approve,
              cancel: () => {
                reviewing = undefined;
                release();
                draw();
              },
            }),
          ],
          actions,
        };
      const run = runs.get(group.id);
      const inside: Child[] = [];
      if (run) inside.push(run.status);
      if (run?.running) {
        inside.push(progress(run, groupText(language, group.id)));
        if (!run.stopping)
          actions.append(
            button(tr("groupStop"), `${group.id}-stop`, false, () => {
              run.stopping = true;
              draw();
            }),
          );
      } else if (run?.failed.size) {
        inside.push(failures(run));
        actions.append(
          button(tr("retry"), `${group.id}-again`, true, () => {
            go(
              run,
              run.review.apps.filter(({ id }) => run.failed.has(id)),
            );
          }),
        );
        // What changed since the review is reviewed again: Install opens a new one.
        if (installable(group))
          actions.append(button(tr("install"), `${group.id}-install`, false, () => open(group)));
      } else if (installable(group))
        actions.append(button(tr("install"), `${group.id}-install`, true, () => open(group)));
      return { inside, actions };
    },
    /**
     * desk.market.get { group }: opens its review when it has an app to install, and answers a
     * promise that settles with it; never installs. Undefined where no review opens.
     */
    offer(id: string): Promise<void> | undefined {
      const group = options.groups().find((g) => g.id === id);
      if (!group || !installable(group)) return undefined;
      open(group);
      return new Promise<void>((resolve) => {
        waiter = resolve;
      });
    },
    release,
  };
}
