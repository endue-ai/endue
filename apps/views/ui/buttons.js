// desk.views' buttons on the view on screen, apart from its engine (engine.js): an item's actions and
// its original link, the notice's action (Undo), and Reconnect, Ask for access and Connect a source.
// Each run names whom it is made for (ADR 0948): an item's action the view, a link the view it is in,
// the notice its opener, and the rest the engine itself.

import { failureKind } from "@endue-ai/ui";
import { keyOf } from "./present.js";
import { fillValue } from "./template.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").ViewFor} ViewFor
 * @typedef {import("./engine.js").Screen} Screen
 * @typedef {import("./engine.js").MenuEntry} MenuEntry
 * @typedef {import("./engine.js").Shown} Shown
 * @typedef {import("./template.js").Env} Env
 */

const codeOf = (/** @type {unknown} */ error) => /** @type {{ code?: string }} */ (error)?.code;

/**
 * @param {AppContext} ctx
 * @param {ReturnType<typeof import("./for-view.js").forView>} calls
 * @param {Screen} screen
 * @param {{ view(): Shown | null, envOf(params: Record<string, unknown>): Env,
 *   because(text: string, error: unknown): Error }} on the view on screen, and how to word a failure
 */
export function createButtons(ctx, calls, screen, { view, envOf, because }) {
  const { t } = ctx.messages;
  /** The live component at a path, and one of its items by key. */
  const at = (/** @type {string} */ path, /** @type {string} [key] */ key) => {
    const entry = view()?.live.get(path);
    const item = key === undefined ? undefined : entry?.model.items.find((i) => keyOf(i) === key);
    return { entry, item };
  };

  /** Run a command for `view`; a failure is said in a toast with its reason, what the person
   * stopped is not. */
  const run = async (
    /** @type {string} */ id,
    /** @type {Record<string, unknown>} */ args,
    /** What did not happen. */
    /** @type {string} */ failed,
    /** @type {ViewFor} */ forWhom,
    /** The caller the run is made for: the view's, for its actions. */
    /** @type {string | undefined} */ made = undefined,
  ) => {
    try {
      return await calls.run(id, args, forWhom, made);
    } catch (error) {
      if (failureKind(error) !== "cancelled") screen.toast(because(failed, error).message);
      return undefined;
    }
  };

  /** An item's link, or one in a markdown component: shell.open checks it against the view. */
  const openOriginal = (/** @type {string} */ url) =>
    run(
      "desk.views.open-original",
      { url, view: view()?.viewFor ?? calls.own },
      t("toast.linkFailed"),
      calls.own,
    );

  /** Run one of a component's actions on an item, its args filled from the item. */
  const act = async (
    /** @type {string} */ path,
    /** @type {number} */ index,
    /** @type {string} */ key,
  ) => {
    const { entry, item } = at(path, key);
    const action = entry?.model.node.actions?.[index];
    const current = view();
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
    const failed = t("toast.didNotWork", { title: shown });
    await run(action.command, named, failed, current.viewFor, current.made);
  };

  return {
    /** Run the action of the notice above the view (the Undo button). */
    noticeAction: async () => {
      const current = view();
      const action = current?.model.notice?.action;
      const args = /** @type {Record<string, unknown>} */ (action?.args ?? {});
      // A notice is its opener's, not the view's: its action is handed by the opener.
      const made = current?.made;
      if (action)
        await run(
          action.command,
          args,
          t("toast.didNotWork", { title: action.title }),
          { by: made ?? ctx.appId },
          made,
        );
    },
    /** Reconnect the source a component reads (the Reconnect button). */
    reconnect: async (/** @type {string} */ path) => {
      const instance = at(path).entry?.model.instance;
      if (instance)
        await run("desk.views.reconnect", { ...instance }, t("toast.notReconnected"), calls.own);
    },
    /** Ask for the data:read a refused component needs (the Ask for access button). */
    requestAccess: async (/** @type {string} */ path) => {
      const scope = at(path).entry?.model.scope;
      if (!scope) return;
      const args = {
        ...(scope.kinds ? { kinds: scope.kinds } : {}),
        ...(scope.sources ? { sources: scope.sources } : {}),
      };
      await run("desk.views.request-access", args, t("toast.accessNotAsked"), calls.own);
    },
    /** Lead to the connectors view for an unbound component (the Connect a source button). */
    connect: async (/** @type {string} */ path) => {
      const { entry } = at(path);
      const current = view();
      if (!entry || !current) return;
      // A require that names its connector (desk.today's GitHub) leads straight to that connector.
      const sources = entry.model.node.binding?.sources ?? [];
      const unbound = sources.find((s) => s.startsWith("$") && !current.bound[s.slice(1)]);
      const connector = unbound ? current.view.requires?.[unbound.slice(1)]?.connector : undefined;
      try {
        const kinds = entry.model.kinds ?? [];
        const args = { ...(connector ? { connector } : {}), kinds };
        await calls.run("desk.connectors.open", args, calls.own);
      } catch (error) {
        if (codeOf(error) !== "unknown_command") {
          screen.toast(because(t("toast.connectorsNotOpened"), error).message);
          return;
        }
        entry.model.message = "Connecting a source comes later.";
        entry.model.say = { id: "state.connectLater" };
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
