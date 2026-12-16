// desk.views without its DOM. It opens a view by id (view.get), binds its requires to connected
// instances (connector.list, asking desk.palette.pick when several match), queries and subscribes
// every binding (data.query, data.subscribe), re-queries a component when data.changed names it,
// follows its sources' status (connector.changed) and the view file (view.changed), and answers its
// commands. A view can also come inline (a preview, preview.js): no file is read or followed then. It
// talks only to ctx and to a screen, so the SDK's test host runs it with a recording one.

import { createAccounts } from "./accounts.js";
import { build, queryOf, scopeOf, settle, settleAll } from "./components.js";
import { madeFor, wireOwnCommands } from "./own-commands.js";
import { endWithPage, paced } from "./pace.js";
import { keyOf } from "./present.js";
import { itemParams, readSavedView } from "./read.js";
import { fill, fillValue } from "./template.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/app-sdk").Invocation} Invocation
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {import("@endue-ai/bridge").ConnectorInfo} ConnectorInfo
 * @typedef {import("@endue-ai/bridge").Item} Item
 * @typedef {import("@endue-ai/bridge").View} View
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
 * @typedef {ReturnType<typeof createEngine>} Engine
 */

const CONNECTORS = /** @type {const} */ ({ permission: "connector:manage" });
/** @type {import("@endue-ai/bridge").ShellOpenPermission} */
const LINKS = { permission: "shell:open", schemes: ["http", "https", "mailto"] };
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
  const clock = options.now ?? (() => Date.now());
  const zone = options.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { t } = ctx.messages;
  const localeNow = () => options.locale ?? ctx.messages.language();
  let locale = localeNow();
  /** @type {ConnectorInfo[]} */
  let connectors = [];
  /** The view on screen, or null; `inline` a view not read from a file, `owner` what opened it,
   * `made` the caller it was opened for when not the desk (its actions run made for that caller).
   * @type {{ id: string, view: View, given: Record<string, unknown>, params: Record<string,
   *   unknown>, bound: Record<string, Bound>, live: Map<string, Live>, model: ViewModel,
   *   opened?: { view: View, bound: Record<string, Bound> },
   *   inline?: View, owner?: unknown, made?: string } | null} */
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
      const page = await ctx.data.query(query);
      if (asked !== entry.asked) return;
      entry.model.items = page.items;
      entry.model.more = page.cursor !== undefined;
      entry.failed = undefined;
      entry.refused = undefined;
    } catch (error) {
      if (asked !== entry.asked) return;
      const permission = /** @type {{ permission?: unknown }} */ (error).permission;
      if (codeOf(error) === "permission_denied")
        entry.refused = /** @type {Live["refused"]} */ (permission ?? scopeOf(query));
      else entry.failed = said(error);
    }
    entry.answered = true;
    show(entry);
  };

  const subscribe = async (/** @type {Live} */ entry) => {
    if (!entry.binding || !current) return;
    const query = queryOf(entry, envOf(current.params));
    entry.unsubscribe = await ctx.data
      .subscribe(
        query,
        paced(() => refresh(entry)),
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
  const open = async (args, invocation) => {
    const made = madeFor(invocation, ctx.appId);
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
    const caller = invocation?.caller ?? "";
    if (
      (caller.startsWith("agent:") || caller.startsWith("mcp:")) &&
      (typeof id !== "string" ||
        Object.keys(/** @type {object} */ (args)).some((key) => key !== "id" && key !== "params"))
    )
      throw new Error("An agent opens a saved view with its id and optional params.");
    if (typeof id !== "string") throw new Error("desk.views.open needs the id of a view.");
    // A desk window's id (an agent's screen, an endue agent's window, an app's) is not a view's:
    // that window opens, as desk.windows.focus opens it (ADR 0770).
    if (!inline && WINDOW_ID.test(id)) {
      await ctx.commands.run("desk.windows.focus", { window: id });
      return { id, window: id };
    }
    const turn = ++opens;
    const found =
      inline ??
      (await ctx.views.get(id).catch((error) => {
        throw new Error(`There is no view ${id}: ${said(error)}`);
      }));
    if (turn !== opens) return { id, replaced: true };
    // A universal view or page (ADR 0102, ADR 0103) is desk.universal's to draw, with its params.
    if (!("layout" in found)) {
      const given = Object.keys(params ?? {}).length ? { id, params } : { id };
      const handed = { ...given, ...(notice ? { notice } : {}) };
      await (made
        ? ctx.commands.run("desk.universal.open", handed, { onBehalfOf: made })
        : ctx.commands.run("desk.universal.open", handed));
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

  /** The live component at a path, and one of its items by key. */
  const at = (/** @type {string} */ path, /** @type {string} [key] */ key) => {
    const entry = current?.live.get(path);
    const item = key === undefined ? undefined : entry?.model.items.find((i) => keyOf(i) === key);
    return { entry, item };
  };

  /** Run a command; a failure is said in a toast. */
  const run = async (
    /** @type {string} */ id,
    /** @type {Record<string, unknown>} */ args,
    /** @type {string} */ failed,
    /** The caller the run is made for: the view's, for its actions. */
    /** @type {string | undefined} */ made = undefined,
  ) => {
    try {
      return await (made
        ? ctx.commands.run(id, args, { onBehalfOf: made })
        : ctx.commands.run(id, args));
    } catch (error) {
      screen.toast(failed || said(error));
      return undefined;
    }
  };

  const openOriginal = (/** @type {string} */ url) =>
    run("desk.views.open-original", { url }, t("toast.linkFailed"));

  /** Run one of a component's actions on an item, its args filled from the item. */
  const act = async (
    /** @type {string} */ path,
    /** @type {number} */ index,
    /** @type {string} */ key,
  ) => {
    const { entry, item } = at(path, key);
    const action = entry?.model.node.actions?.[index];
    if (!entry || !item || !action || !current) return;
    const args = fillValue(
      action.args ?? { source: "{source}", id: "{id}" },
      item,
      envOf(current.params),
    );
    const shown = action.title ?? action.command;
    const named = /** @type {Record<string, unknown>} */ (
      args && typeof args === "object" ? args : { value: args }
    );
    await run(action.command, named, t("toast.didNotWork", { title: shown }), current.made);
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
      if (event.data.change === "saved")
        void open({ id: current.id, params: given, bindings: bound }).catch(() => {});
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
    /** Run the action of the notice above the view (the Undo button). */
    noticeAction: async () => {
      const action = current?.model.notice?.action;
      const args = /** @type {Record<string, unknown>} */ (action?.args ?? {});
      if (action)
        await run(
          action.command,
          args,
          t("toast.didNotWork", { title: action.title }),
          current?.made,
        );
    },
    /** Reconnect the source a component reads (the Reconnect button). */
    reconnect: async (/** @type {string} */ path) => {
      const instance = at(path).entry?.model.instance;
      if (instance) await run("desk.views.reconnect", { ...instance }, "");
    },
    /** Ask for the data:read a refused component needs (the Ask for access button). */
    requestAccess: async (/** @type {string} */ path) => {
      const scope = at(path).entry?.model.scope;
      if (!scope) return;
      const args = {
        ...(scope.kinds ? { kinds: scope.kinds } : {}),
        ...(scope.sources ? { sources: scope.sources } : {}),
      };
      await run("desk.views.request-access", args, "");
    },
    /** Lead to the connectors view for an unbound component (the Connect a source button). */
    connect: async (/** @type {string} */ path) => {
      const { entry } = at(path);
      if (!entry || !current) return;
      // A require that names its connector (desk.today's GitHub) leads straight to that connector.
      const sources = entry.model.node.binding?.sources ?? [];
      const unbound = sources.find((s) => s.startsWith("$") && !current?.bound[s.slice(1)]);
      const connector = unbound ? current.view.requires?.[unbound.slice(1)]?.connector : undefined;
      try {
        await ctx.commands.run("desk.connectors.open", {
          ...(connector ? { connector } : {}),
          kinds: entry.model.kinds ?? [],
        });
      } catch (error) {
        entry.model.message =
          codeOf(error) === "unknown_command" ? "Connecting a source comes later." : said(error);
        if (codeOf(error) === "unknown_command") entry.model.say = { id: "state.connectLater" };
        else delete entry.model.say;
        screen.update(entry.model, envOf(current.params));
      }
    },
    /** Enter on an item: its component's first action, or the original app when it has none. */
    activate: async (/** @type {string} */ path, /** @type {string} */ key) => {
      const { entry, item } = at(path, key);
      if (!entry || !item) return;
      if (entry.model.node.actions?.length) await act(path, 0, key);
      else if (item.deepLink) await openOriginal(item.deepLink);
    },
    /** The action menu for an item: the component's actions in order, then the original app. */
    menu: (/** @type {string} */ path, /** @type {string} */ key) => {
      const { entry, item } = at(path, key);
      if (!entry || !item) return [];
      /** @type {MenuEntry[]} */
      const entries = (entry.model.node.actions ?? []).map((a, i) => ({
        label: a.title ?? a.command,
        action: i,
      }));
      if (item.deepLink) entries.push({ label: t("menu.original"), original: item.deepLink });
      return entries;
    },
    /** Run what a menu entry names. */
    choose: async (
      /** @type {string} */ path,
      /** @type {string} */ key,
      /** @type {MenuEntry} */ entry,
    ) => {
      if (entry.original !== undefined) await openOriginal(entry.original);
      else if (entry.action !== undefined) await act(path, entry.action, key);
    },
    /** A link in a markdown component, in the browser or the mail app (shell.open). */
    link: (/** @type {string} */ href) => openOriginal(href),
  };
}
