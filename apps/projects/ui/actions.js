// The app's side of the bridge: reading task items from the desk's index (data.* under its
// data:read grant, with one ask on a refusal) and acting on them through the commands a task
// connector provides (cmd.invoke under cmd:invoke). A connector `acme.jira` that brings tasks in
// provides `acme.jira.task.move { instance, id, status }` and `acme.jira.task.update { instance,
// id, due?, start?, priority?, assignee? }`; views, Eris and agents run the same ids. Every
// failure is an Error whose message is the sentence the person reads.

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").ItemQuery} ItemQuery
 * @typedef {import("@endue-ai/bridge").ItemPage} ItemPage
 * @typedef {import("@endue-ai/bridge").DataReadPermission} DataReadPermission
 * @typedef {import("@endue-ai/bridge").Item} Item
 * @typedef {import("@endue-ai/bridge").ItemChange} ItemChange
 * @typedef {import("@endue-ai/bridge").ItemSource} ItemSource
 * @typedef {import("./state.js").Action} Action
 */

import { anyOf, failure, t } from "./words.js";

/** The actions a task connector provides, as the suffix of its command ids. */
export const ACTIONS = /** @type {const} */ (["move", "update"]);
/** The cmd:invoke patterns that cover them, whichever connector provides them. */
export const ACTION_PATTERNS = ACTIONS.map((action) => `*.task.${action}`);
/** The scope every read carries: task items of every connector. */
export const READ = /** @type {DataReadPermission} */ ({
  permission: "data:read",
  kinds: ["task"],
});
/** The scope of connector.list: which connectors are installed, connected or not. */
export const CONNECTORS = /** @type {const} */ ({ permission: "connector:manage" });
/** The links the app opens: the original issue, on the web. */
export const LINKS = /** @type {const} */ ({ permission: "shell:open", schemes: ["https"] });

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";

/** The command id of an action of the connector a source belongs to. */
export const actionId = (/** @type {string} */ connector, /** @type {Action} */ action) =>
  `${connector}.task.${action}`;

/** @param {Pick<AppContext, "bridge" | "commands" | "data">} ctx */
export function createActions({ bridge, commands, data }) {
  let asked = false;

  /** The installed connectors that bring tasks, by name, connected or not; none when unknown. */
  const installed = async () => {
    const listed = await bridge
      .call("connector.list", { scope: CONNECTORS })
      .catch(() => ({ connectors: [] }));
    const bringing = listed.connectors.filter((c) => c.resources.some((r) => r.kind === "task"));
    return [...new Set(bringing.map((c) => c.title ?? c.id))];
  };

  /**
   * A read under the data:read scope; a refusal is asked for once per session, then said.
   * @template T
   * @param {string} what
   * @param {() => Promise<T>} call
   * @returns {Promise<T>}
   */
  const read = async (what, call) => {
    const failed = (/** @type {unknown} */ error) => failure(`error.failed.${what}`, {}, error);
    /** @type {unknown} */
    let refused;
    try {
      return await call();
    } catch (error) {
      if (codeOf(error) !== "permission_denied" || asked) throw failed(error);
      refused = error;
    }
    asked = true;
    const decision = await bridge
      .call("perm.request", { permission: READ, reason: t("perm.reason") })
      .catch(() => ({ granted: false }));
    if (!decision.granted) throw failed(refused);
    try {
      return await call();
    } catch (error) {
      throw failed(error);
    }
  };

  return {
    /** One page of tasks. @param {ItemQuery} query @returns {Promise<ItemPage>} */
    query: (query) => read("tasks", () => bridge.call("data.query", { query, scope: READ })),

    /** One task by its source and id, or undefined. */
    get: async (/** @type {ItemSource} */ source, /** @type {string} */ id) =>
      (await read("task", () => bridge.call("data.get", { source, id, scope: READ }))).item,

    /** Hear the index change for task items; resolves with what ends that. */
    subscribe: (/** @type {(changes: ItemChange[]) => void} */ listener) =>
      read("changes", () => data.subscribe({ kinds: ["task"] }, listener, { scope: READ })),

    /** The connected sources with task items, as `connector/instance`. */
    sources: async () => {
      const catalog = await bridge.call("catalog.get", {}).catch(() => ({ connectors: [] }));
      return catalog.connectors
        .filter((c) => c.kinds.some((k) => k.kind === "task"))
        .flatMap((c) => c.instances.map((instance) => ({ connector: c.id, instance })));
    },

    installed,

    /** Which actions each connector provides, by its command ids in the registry. */
    available: async () => {
      const { commands } = await bridge
        .call("cmd.list", { scope: { permission: "cmd:invoke", ids: ACTION_PATTERNS } })
        .catch(() => ({ commands: [] }));
      /** @type {Record<string, Action[]>} */
      const out = {};
      for (const { id } of commands) {
        const match = /^(.+)\.task\.(move|update)$/.exec(id);
        if (!match?.[1]) continue;
        const list = out[match[1]] ?? [];
        list.push(/** @type {Action} */ (match[2]));
        out[match[1]] = list;
      }
      return out;
    },

    /**
     * Run an action of a connector. A connector without it, or a failure, is one sentence.
     * @param {string} connector
     * @param {Action} action
     * @param {Record<string, unknown>} args
     */
    run: async (connector, action, args) => {
      const id = actionId(connector, action);
      try {
        return await commands.run(id, args);
      } catch (error) {
        if (codeOf(error) === "unknown_command")
          throw failure(`error.no.${action}`, { source: connector });
        throw failure(`error.${action}Failed`, {}, error);
      }
    },

    /** The person types one answer in the palette; undefined when nothing was picked. */
    pick: async (/** @type {string} */ title, /** @type {string} */ placeholder) => {
      try {
        const answer = await commands.run("desk.palette.pick", {
          title,
          items: [],
          free: true,
          placeholder,
        });
        return typeof answer === "string" ? answer : undefined;
      } catch (error) {
        if (codeOf(error) !== "unknown_command") return undefined;
        throw failure("error.palette", { title });
      }
    },

    /** Lead the person to connecting a task source, when an installed connector brings tasks. */
    connect: async () => {
      const names = await installed();
      if (names.length === 0) throw failure("empty.noConnector");
      try {
        await commands.run("desk.connectors.open", { kinds: ["task"] });
      } catch (error) {
        throw codeOf(error) === "unknown_command"
          ? failure("error.connectFirst", { names: anyOf(names) })
          : failure("error.connectFailed", {}, error);
      }
    },

    /** Open the original issue in the browser. */
    openLink: async (/** @type {string} */ url) => {
      if (!/^https:\/\//i.test(url)) throw failure("error.https");
      try {
        await bridge.call("shell.open", { target: url, scope: LINKS });
      } catch (error) {
        throw failure("error.linkFailed", {}, error);
      }
    },
  };
}
