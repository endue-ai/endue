// The chat app's side of the bridge: reading chat messages from the desk's index (data.* under
// its data:read grant, with one ask on a refusal) and acting through the commands every chat
// connector provides by one convention (cmd.invoke under cmd:invoke). A connector `acme.slack`
// provides `acme.slack.chat.send`, `.chat.react`, `.chat.read`, `.chat.edit` and `.chat.delete`;
// views, Eris and agents run the same ids. Every failure is an Error whose message is the
// sentence the person reads.
import { createKey } from "./key.js";
import { safeHref } from "./markup.js";
import { englishOr, Said, t } from "./say.js";
import { NO_CONNECTOR } from "./state.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").ItemQuery} ItemQuery
 * @typedef {import("@endue-ai/bridge").ItemPage} ItemPage
 * @typedef {import("@endue-ai/bridge").ItemChange} ItemChange
 * @typedef {import("@endue-ai/bridge").DataReadPermission} DataReadPermission
 * @typedef {import("@endue-ai/bridge").ItemSource} ItemSource
 * @typedef {import("./state.js").Action} Action
 */

/** The actions a chat connector provides, as the suffix of its command ids. */
export const ACTIONS = /** @type {const} */ (["send", "react", "read", "edit", "delete"]);
/** The cmd:invoke patterns that cover them, whichever connector provides them. */
export const ACTION_PATTERNS = ACTIONS.map((action) => `*.chat.${action}`);
/** The scope every read carries: message items of every connector. */
export const READ = /** @type {DataReadPermission} */ ({
  permission: "data:read",
  kinds: ["message"],
});
/** The links a message may open: in the browser or the mail app (ADR 0047). */
export const LINKS = /** @type {const} */ ({
  permission: "shell:open",
  schemes: ["http", "https", "mailto"],
});
/** The scope of connector.list: which connectors are installed, connected or not. */
export const CONNECTORS = /** @type {const} */ ({ permission: "connector:manage" });
/** What each action is, in the sentence that says a connector lacks it. */
const VERBS = /** @type {Record<Action, string>} */ ({
  send: "send messages",
  react: "react",
  read: "mark messages read",
  edit: "edit messages",
  delete: "delete messages",
});

const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";
/** What a read is of, in the sentence that says it failed. */
const WHAT = {
  messages: { id: "messages", text: "messages" },
  message: { id: "message", text: "the message" },
  changes: { id: "changes", text: "changes to messages" },
};

/** The error of a connector that lacks an action. @param {string} connector @param {Action} action */
export const cannot = (connector, action) =>
  new Said(
    `cannot.${action}`,
    { connector, command: actionId(connector, action) },
    `${connector} cannot ${VERBS[action]}: it provides no ${actionId(connector, action)}.`,
  );

/** A CommandFailed reads "acme.slack.chat.send: failed: <why>"; the person gets the why. */
const whyOf = (/** @type {unknown} */ error) =>
  (error instanceof Error ? error.message : String(error)).replace(/^[a-z.*-]+: [a-z_]+: /, "");

/** A failure's reason as a sentence's end: without its full stop. @param {unknown} error */
const why = (error) => whyOf(error).replace(/\.$/, "");

/** The command id of an action of the connector a source belongs to. */
export const actionId = (/** @type {string} */ connector, /** @type {Action} */ action) =>
  `${connector}.chat.${action}`;

/** @param {Pick<AppContext, "bridge" | "commands" | "data">} ctx */
export function createActions({ bridge, commands, data }) {
  const key = createKey(bridge);
  let asked = false;

  /** The installed connectors that bring messages, by name, connected or not; none when unknown. */
  const installed = async () => {
    const listed = await bridge
      .call("connector.list", { scope: CONNECTORS })
      .catch(() => ({ connectors: [] }));
    const bringing = listed.connectors.filter((c) => c.resources.some((r) => r.kind === "message"));
    return [...new Set(bringing.map((c) => c.title ?? c.id))];
  };

  /**
   * A read under the data:read scope; a refusal is asked for once per session, then said.
   * @template T
   * @param {{ id: string, text: string }} what
   * @param {() => Promise<T>} call
   * @returns {Promise<T>}
   */
  const read = async (what, call) => {
    const refused = new Said(`denied.${what.id}`, {}, `Not allowed to read ${what.text}.`);
    const failed = (/** @type {unknown} */ error) =>
      new Said(
        `read.${what.id}`,
        { code: codeOf(error) },
        `Could not read ${what.text}: ${codeOf(error)}.`,
      );
    try {
      return await call();
    } catch (error) {
      if (codeOf(error) !== "permission_denied") throw failed(error);
      if (asked) throw refused;
    }
    asked = true;
    const decision = await bridge
      .call("perm.request", { permission: READ, reason: t("reason.read") })
      .catch(() => ({ granted: false }));
    if (!decision.granted) throw refused;
    try {
      return await call();
    } catch (error) {
      throw codeOf(error) === "permission_denied" ? refused : failed(error);
    }
  };

  return {
    /** One page of messages. @param {ItemQuery} query @returns {Promise<ItemPage>} */
    query: (query) => read(WHAT.messages, () => bridge.call("data.query", { query, scope: READ })),

    /** One message by its source and id, or undefined. */
    get: async (/** @type {ItemSource} */ source, /** @type {string} */ id) =>
      (await read(WHAT.message, () => bridge.call("data.get", { source, id, scope: READ }))).item,

    /**
     * Hear the index change for chat messages; resolves with what ends that.
     * @param {ItemQuery} query
     * @param {(changes: ItemChange[]) => void} listener
     */
    subscribe: (query, listener) =>
      read(WHAT.changes, () => data.subscribe(query, listener, { scope: READ })),

    /** The accounts that bring messages in, as `connector/instance`. */
    accounts: async () => {
      const catalog = await bridge.call("catalog.get", {}).catch(() => ({ connectors: [] }));
      return catalog.connectors
        .filter((c) => c.kinds.some((k) => k.kind === "message"))
        .flatMap((c) => c.instances.map((instance) => `${c.id}/${instance}`))
        .sort();
    },

    installed,

    /**
     * Lead the person to connecting an account: the desk's Connections, with the connectors that
     * bring messages first. With none installed there is nothing to connect, which is said.
     */
    connect: async () => {
      const names = await installed();
      if (names.length === 0) throw new Said("noConnector", {}, NO_CONNECTOR);
      try {
        await commands.run("desk.connectors.open", { kinds: ["message"] });
      } catch (error) {
        throw codeOf(error) === "unknown_command"
          ? new Said(
              "connectFirst",
              { names },
              `Connect ${englishOr(names)} from the desk's connectors first.`,
            )
          : new Said(
              "connectorsFailed",
              { why: why(error) },
              `Could not open the connectors: ${why(error)}.`,
            );
      }
    },

    /** Which actions each connector provides, by its command ids in the registry. */
    available: async () => {
      const { commands: list } = await bridge
        .call("cmd.list", { scope: { permission: "cmd:invoke", ids: ACTION_PATTERNS } })
        .catch(() => ({ commands: [] }));
      /** @type {Map<string, Set<Action>>} */
      const out = new Map();
      for (const { id } of list) {
        // The app's own commands (endue.chat.send) are not a connector's.
        if (id.startsWith("endue.chat.")) continue;
        const match = /^(.+)\.chat\.(send|react|read|edit|delete)$/.exec(id);
        if (!match) continue;
        const [, connector = "", action] = match;
        const set = out.get(connector) ?? new Set();
        set.add(/** @type {Action} */ (action));
        out.set(connector, set);
      }
      return out;
    },

    /**
     * Run an action of a connector. A connector without it, or a failure, is one sentence.
     * @param {string} connector
     * @param {Action} action
     * @param {Record<string, unknown>} args
     * @param {boolean} [quiet] done by the page itself (read on open): the key is not widened
     */
    run: async (connector, action, args, quiet = false) => {
      const id = actionId(connector, action);
      if (!(await key.ready(connector, action, !quiet)))
        throw new Said("keyNotYet", {}, "The endue account's chat is read only for now.");
      try {
        return await commands.run(id, args);
      } catch (error) {
        const code = codeOf(error);
        if (code === "unknown_command") throw cannot(connector, action);
        if (code === "permission_denied")
          throw new Said("deniedRun", { command: id }, `Not allowed to run ${id}.`);
        throw new Said(
          `couldNot.${action}`,
          { why: why(error) },
          `Could not ${action}: ${why(error)}.`,
        );
      }
    },

    /**
     * The person picks one of the items, or types an answer when `free`; undefined when nothing.
     * @param {{ title: string, items?: Array<{ id: string, label: string, detail?: string }>,
     *   free?: boolean, placeholder?: string }} ask
     */
    pick: async (ask) => {
      try {
        const answer = await commands.run("desk.palette.pick", {
          items: [],
          free: false,
          ...ask,
        });
        return typeof answer === "string" && answer !== "" ? answer : undefined;
      } catch (error) {
        if (codeOf(error) !== "unknown_command") return undefined;
        throw new Said(
          "noPalette",
          { title: ask.title },
          `${ask.title}: the palette is not available.`,
        );
      }
    },

    /** Tell the person something outside the surface; silently nothing without ui:notify. */
    notify: (/** @type {string} */ title, /** @type {string} */ body) =>
      bridge
        .call("ui.notify", { title, body, level: "info", scope: { permission: "ui:notify" } })
        .catch(() => undefined),

    /** Open a link of a message in the browser or the mail app; other schemes are refused. */
    open: async (/** @type {string} */ url) => {
      const href = safeHref(url);
      if (!href) throw new Said("onlyLinks", {}, "Only web and mail links open from a message.");
      try {
        await bridge.call("shell.open", { target: href, scope: LINKS });
      } catch (error) {
        throw codeOf(error) === "permission_denied"
          ? new Said("deniedLinks", {}, "Not allowed to open links.")
          : new Said(
              "linkFailed",
              { code: codeOf(error) },
              `Could not open the link: ${codeOf(error)}.`,
            );
      }
    },
  };
}
