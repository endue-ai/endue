// desk.views without its DOM. It opens a view by id (view.get), binds its requires to connected
// instances (connector.list, asking desk.palette.pick when several match), queries and subscribes
// every binding (data.query, data.subscribe), re-queries a component when data.changed names it,
// follows its sources' status (connector.changed) and the view file (view.changed), and answers its
// commands. A view can also come inline (a preview, preview.js): no file is read or followed then. It
// talks only to ctx and to a screen, so the SDK's test host runs it with a recording one. Each call it
// makes for a view names that view (for-view.js, ADR 0948).

import { worded } from "@endue-ai/ui";
import { createAccounts } from "./accounts.js";
import { createButtons } from "./buttons.js";
import { build, queryOf, scopeOf, settle, settleAll } from "./components.js";
import { forView, handedFor, savedFor } from "./for-view.js";
import { madeFor, wireOwnCommands } from "./own-commands.js";
import { endWithPage, paced } from "./pace.js";
import { itemParams, readSavedView } from "./read.js";
import { fill } from "./template.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/app-sdk").Invocation} Invocation
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {import("@endue-ai/bridge").ConnectorInfo} ConnectorInfo
 * @typedef {import("@endue-ai/bridge").Item} Item
 * @typedef {import("@endue-ai/bridge").View} View
 * @typedef {import("@endue-ai/bridge").ViewFor} ViewFor
 * @typedef {import("./components.js").ComponentModel} ComponentModel
 * @typedef {import("./components.js").NodeModel} NodeModel
 * @typedef {import("./components.js").Live} Live
 * @typedef {import("./resolve.js").Bound} Bound
 * @typedef {import("./template.js").Env} Env
 * @typedef {{ text: string, action?: { title: string, command: string, args?: unknown } }} Notice
 * @typedef {{ id: string, title: string, description: string, root: NodeModel, env: Env,
 *   preview?: { note: string }, notice?: Notice }} ViewModel
 * @typedef {{ draw(model: ViewModel | null): void, update(component: ComponentModel, env: Env, again?: boolean): void,
 *   notice(text: string): void, toast(text: string): void, speak(): void }} Screen
 * @typedef {{ now?: () => number, zone?: string, locale?: string, readTools: import("./read.js").ReadTools }} EngineOptions
 * @typedef {{ label: string, action?: number, original?: string }} MenuEntry
 * @typedef {{ id: string, view: View, given: Record<string, unknown>, params: Record<string,
 *   unknown>, bound: Record<string, Bound>, live: Map<string, Live>, model: ViewModel,
 *   opened?: { view: View, bound: Record<string, Bound> }, viewFor: ViewFor,
 *   inline?: View, owner?: unknown, made?: string }} Shown
 * @typedef {ReturnType<typeof createEngine>} Engine
 */

const codeOf = (/** @type {unknown} */ error) => /** @type {{ code?: string }} */ (error)?.code;
const said = (/** @type {unknown} */ error) =>
  error instanceof Error ? error.message : String(error);

/** A desk window's id, which desk.views.open hands to desk.windows.focus: no view id has a colon. */
const WINDOW_ID = /^(local|endue-agent|endue-space|agent|app):./;

/**
 * @param {AppContext} ctx
 * @param {Screen} screen
 * @param {EngineOptions} [options]
 */
export function createEngine(ctx, screen, options) {
  const accounts = createAccounts(ctx);
  const calls = forView(ctx);
  const clock = options.now ?? (() => Date.now());
  const zone = options.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { t } = ctx.messages;
  /** What did not happen, and why, in the desk's language. */
  const because = (/** @type {string} */ text, /** @type {unknown} */ error) =>
    worded(text, error, ctx.messages.language());
  const localeNow = () => options.locale ?? ctx.messages.language();
  let locale = localeNow();
  /** @type {ConnectorInfo[]} */
  let connectors = [];
  /** The view on screen, or null; `inline` a view not read from a file, `owner` what opened it,
   * `made` the caller it was opened for when not the desk (its actions run made for that caller),
   * `viewFor` the view its calls name. @type {Shown | null} */
  let current = null;
  let opens = 0;
  /** The title of the view removed while on screen, whose notice is still up. @type {string | undefined} */
  let removed;
  /** Told when the view on screen goes (closed, or another opened). @type {Set<(left: typeof current) => void>} */
  const leaving = new Set();

  /** @returns {Env} */
  const envOf = (/** @type {Record<string, unknown>} */ params) => ({
    zone: typeof params.timeZone === "string" ? params.timeZone : zone,
    locale,
    now: clock(),
    params,
  });
  const ago = (/** @type {number} */ ms) =>
    fill("{at|relative}", { at: new Date(clock() + ms).toISOString() }, envOf({}));

  const show = (/** @type {Live} */ entry) => {
    if (!current || current.live.get(entry.model.path) !== entry) return;
    settle(entry, connectors, envOf(current.params), ago);
    screen.update(entry.model, envOf(current.params));
  };

  /** Ask a component's query again; its items stay on screen until the answer. */
  const refresh = async (/** @type {Live} */ entry) => {
    if (!entry.binding || !current) return;
    const asked = ++entry.asked;
    const query = queryOf(entry, envOf(current.params));
    try {
      const page = await calls.query(query, current.viewFor);
      if (asked !== entry.asked) return;
      entry.model.items = page.items;
      entry.model.more = page.cursor !== undefined;
      entry.failed = undefined;
      entry.refused = undefined;
    } catch (error) {
      if (asked !== entry.asked || !current) return;
      const permission = /** @type {{ permission?: unknown }} */ (error).permission;
      if (codeOf(error) === "permission_denied") {
        entry.refused = /** @type {Live["refused"]} */ (permission ?? scopeOf(query));
        // An app's view reads what its app may: this app's Ask for access is no help.
        entry.supplied = "app" in current.viewFor ? current.viewFor.app : undefined;
      } else entry.failed = said(error);
    }
    entry.answered = true;
    show(entry);
  };

  const subscribe = async (/** @type {Live} */ entry) => {
    if (!entry.binding || !current) return;
    const query = queryOf(entry, envOf(current.params));
    entry.unsubscribe = await calls
      .subscribe(
        query,
        paced(() => refresh(entry)),
        current.viewFor,
      )
      .catch(() => undefined);
    // Opened something else meanwhile: this subscription is already of no use.
    if (!current || current.live.get(entry.model.path) !== entry) entry.unsubscribe?.();
  };

  endWithPage(
    ctx.surface,
    () => [...(current?.live.values() ?? [])],
    (entry) => Promise.all([subscribe(entry), refresh(entry)]),
  );

  /** End every subscription of the view on screen and forget it. */
  const end = () => {
    for (const listener of leaving) listener(current);
    for (const entry of current?.live.values() ?? []) {
      entry.unsubscribe?.();
      entry.binding = undefined;
    }
    current = null;
  };

  /**
   * desk.views.open { id, params?, bindings?, notice? }: read, bind, draw, query and subscribe, then
   * show. With `view` instead of an id the view is drawn as given (preview.js passes `preview` and
   * `owner` too); `notice` is drawn above the view with its action.
   * @param {unknown} args
   * @param {Invocation} [invocation]
   */
  const open = (args, invocation) => {
    const caller = invocation?.caller ?? "";
    const given = /** @type {Record<string, unknown>} */ (args ?? {});
    if (
      (caller.startsWith("agent:") || caller.startsWith("mcp:")) &&
      (typeof given.id !== "string" ||
        Object.keys(given).some((key) => key !== "id" && key !== "params"))
    )
      throw new Error("An agent opens a saved view with its id and optional params.");
    return openAs(args, madeFor(invocation, ctx.appId), handedFor(invocation));
  };

  /**
   * Open as `open` does, its runs made for `made` and a view passed inline as handed by `handed`.
   * @param {unknown} args @param {string | undefined} made @param {ViewFor} handed
   */
  const openAs = async (args, made, handed) => {
    const {
      view: inline,
      params = {},
      bindings = {},
      preview,
      notice,
      owner,
    } = /** @type {{ view?: View, params?: Record<string, unknown>, bindings?: Record<string,
     *  import("./resolve.js").Binding>, preview?: { note: string }, notice?: Notice,
     *  owner?: unknown }} */ (args ?? {});
    const id = inline ? inline.id : /** @type {{ id?: unknown } | undefined} */ (args)?.id;
    if (typeof id !== "string") throw new Error("desk.views.open needs the id of a view.");
    // A desk window's id (an agent's screen, an endue agent's window, an app's) is not a view's:
    // that window opens, as desk.windows.focus opens it (ADR 0770).
    if (!inline && WINDOW_ID.test(id)) {
      await calls.run("desk.windows.focus", { window: id }, calls.own);
      return { id, window: id };
    }
    const turn = ++opens;
    const answer = inline
      ? undefined
      : await ctx.views.find(id).catch((error) => {
          if (codeOf(error) === "not_found")
            throw Object.assign(new Error(t("notice.noView", { id })), { cause: error });
          throw because(t("notice.viewNotRead", { id }), error);
        });
    const found = inline ?? /** @type {import("@endue-ai/bridge").ViewGetResult} */ (answer).view;
    const viewFor = answer ? savedFor(id, answer) : handed;
    if (turn !== opens) return { id, replaced: true };
    // A universal view or page (ADR 0102, ADR 0103) is desk.universal's to draw, with its params.
    if (!("layout" in found)) {
      const given = Object.keys(params ?? {}).length ? { id, params } : { id };
      const universal = { ...given, ...(notice ? { notice } : {}) };
      // desk.universal looks the view up by its id again, and names its supplier itself.
      await calls.run("desk.universal.open", universal, calls.own, made);
      return { id, universal: true };
    }
    const view = /** @type {View} */ (found);
    const listed = await accounts.list();
    const choice = await accounts.resolve(view, listed?.connectors ?? [], bindings, {
      saved: !inline,
      active: () => turn === opens,
    });
    if (turn !== opens) return { id, replaced: true };
    end();
    connectors = listed?.connectors ?? [];
    const given = params;
    const resolved = itemParams(view, given);
    const env = envOf(resolved);
    const { root, live } = build(view.layout, choice.bound, env);
    const title = fill(view.title, {}, env);
    // A view that is one component names it by the view's title.
    if (root.kind === "component" && !root.title) root.label = title;
    const model = {
      id,
      title,
      description: view.description ?? "",
      root,
      env,
      ...(preview ? { preview } : {}),
      ...(notice ? { notice } : {}),
    };
    current = {
      id,
      view,
      given,
      params: resolved,
      bound: choice.bound,
      live,
      model,
      inline,
      owner,
      viewFor,
      ...(made ? { made } : {}),
    };
    const opened = listed ? { view, bound: choice.bound } : undefined;
    current.opened = opened;
    removed = undefined;
    settleAll(live, connectors, env, ago, opened, t);
    screen.draw(model);
    // Each binding's query and subscription leave together, in layout order.
    await Promise.all([...live.values()].flatMap((entry) => [refresh(entry), subscribe(entry)]));
    if (turn !== opens) return { id, replaced: true };
    ctx.surface.show();
    return { id, title: model.title };
  };

  /** Close the view, or only the view `id`; a proposed one `aside` for a window is only hidden. */
  const close = (/** @type {unknown} */ args) => {
    const { id, aside } = /** @type {{ id?: unknown, aside?: unknown }} */ (args ?? {});
    if (typeof id === "string" && id !== current?.id) return undefined;
    if (aside === true && current?.model.preview) {
      ctx.surface.hide();
      return { kept: true };
    }
    opens++;
    end();
    removed = undefined;
    screen.draw(null);
    ctx.surface.hide();
  };

  /** The language changed: components are settled and drawn again, the rest worded in place. */
  const speak = () => {
    locale = localeNow();
    if (current) {
      const env = envOf(current.params);
      current.model.env = env;
      settleAll(current.live, connectors, env, ago, current.opened, t);
      for (const entry of current.live.values()) screen.update(entry.model, env, true);
    } else if (removed !== undefined) screen.notice(t("notice.removed", { title: removed }));
    screen.speak();
  };
  ctx.messages.onChange(speak);

  ctx.commands.on("desk.views.open", open);
  ctx.commands.on("desk.views.list", async () => ({ views: await ctx.views.list() }));
  ctx.commands.on("desk.views.read", readSavedView(ctx, accounts, envOf, options.readTools));
  ctx.commands.on("desk.views.close", (args) => close(args));
  wireOwnCommands(ctx, {
    title: () => current?.model.title ?? t("access.thisView"),
    refreshRefused: () =>
      Promise.all([...(current?.live.values() ?? [])].filter((e) => e.refused).map(refresh)),
  });

  ctx.bridge.onEvent((/** @type {BridgeEvent} */ event) => {
    if (event.event === "connector.changed") {
      const { connector, instance, change, status } = event.data;
      const owner = connectors.find((c) => c.id === connector);
      const found = owner?.instances.find((i) => i.instance === instance);
      if (found && status) found.status = status;
      else if (owner && change === "disconnected")
        owner.instances = owner.instances.filter((i) => i !== found);
      for (const entry of current?.live.values() ?? []) show(entry);
    } else if (event.event === "view.changed" && event.data.id === current?.id && !current.inline) {
      const { given, bound, model } = current;
      // Read again for whom it was opened for: its runs stay made for that caller.
      if (event.data.change === "saved")
        void openAs({ id: current.id, params: given, bindings: bound }, current.made, {
          by: "desk",
        }).catch(() => {});
      else {
        end();
        screen.draw(null);
        removed = model.title;
        screen.notice(t("notice.removed", { title: removed }));
      }
    }
  });

  return {
    open,
    close: () => close(),
    /** Hear the view on screen go: closed, or replaced by another. */
    onLeave: (/** @type {(left: typeof current) => void} */ listener) => {
      leaving.add(listener);
    },
    ...createButtons(ctx, calls, screen, { view: () => current, envOf, because }),
  };
}
