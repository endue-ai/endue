// endue.system (ADR 0470): the computer itself through system.*, as agent commands and as the page's
// controls, which run the same functions. A change to the sound or the appearance answers the state
// before and after, lands on the desk's undo stack (`endue.system.restore`), and, when an agent made
// it, is told on a notice whose Undo puts it back. An act names the invocation it runs for, so the
// core gives it the agent's tier: a lock the person's line did not ask for waits for them, and a
// restart was held for their approval before it reached the app.

export const PREFIX = "endue.system.";
const READ = { permission: "system:read" };
/** @param {string[]} groups */
const control = (groups) => ({ permission: "system:control", groups });

/** Each act's group (ADR 0465). */
export const GROUP = /** @type {const} */ ({
  "sleep-display": "display",
  screenshot: "display",
  lock: "session",
  "log-out": "session",
  sleep: "power",
  restart: "power",
  "shut-down": "power",
});
export const ACTS = /** @type {Array<keyof typeof GROUP>} */ (Object.keys(GROUP));
/** What the person may undo. */
export const CHANGES = ["volume", "mute", "appearance"];

/**
 * @typedef {{ volume: number, muted: boolean, appearance: "light" | "dark",
 *   power?: { battery: boolean, charge?: number, charging?: boolean, minutesLeft?: number } }} State
 * @typedef {{ invocationId?: string, caller?: string, onBehalfOf?: string }} From
 * @typedef {{ call(method: string, params: Record<string, unknown>): Promise<any> }} Bridge
 * @typedef {(id: string, params?: Record<string, string | number>) => string} T
 */

/** Whether `from` is an agent or an MCP server, never the person. */
export const fromAgent = (/** @type {From | undefined} */ from) =>
  [from?.caller, from?.onBehalfOf].some(
    (c) => typeof c === "string" && (c.startsWith("agent:") || c.startsWith("mcp:")),
  );

/** An agent's name for people: `agent:eris` is Eris. */
export function agentName(/** @type {From | undefined} */ from) {
  const id = (from?.onBehalfOf ?? from?.caller ?? "").replace(/^(agent|mcp):/, "");
  if (id === "eris") return "Eris";
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : "An agent";
}

/** @param {unknown} value */
const object = (value) =>
  value && typeof value === "object" ? /** @type {Record<string, any>} */ (value) : {};

/**
 * The system calls behind the commands and the page.
 * @param {Bridge} bridge
 * @param {T} t
 * @param {(state: State) => void} shown  hears every state read or set
 */
export function createSystem(bridge, t, shown) {
  /** @returns {Promise<State>} */
  async function state() {
    const now = await bridge.call("system.state", { scope: READ });
    shown(now);
    return now;
  }

  /**
   * Set `fields` (volume, muted, appearance), then say so on a notice with Undo when an agent did.
   * @param {{ volume?: number, muted?: boolean, appearance?: "light" | "dark" }} fields
   * @param {State} before
   * @param {string} what  the notice's message id
   * @param {From | undefined} from
   */
  async function change(fields, before, what, from) {
    const groups = [];
    if (fields.volume !== undefined || fields.muted !== undefined) groups.push("sound");
    if (fields.appearance !== undefined) groups.push("appearance");
    /** @type {State} */
    const after = await bridge.call("system.set", { ...fields, scope: control(groups) });
    shown(after);
    const result = { before, after };
    if (fromAgent(from)) {
      const words = { agent: agentName(from), volume: after.volume };
      await bridge
        .call("ui.notify", {
          title: t(what, words),
          level: "success",
          action: { label: t("undo"), command: `${PREFIX}restore`, args: { result } },
          scope: { permission: "ui:notify" },
        })
        .catch(() => {});
    }
    return result;
  }

  return {
    state,

    /** @param {unknown} args @param {From} [from] */
    async volume(args, from) {
      const { level, change: by } = object(args);
      const before = await state();
      const raw = typeof level === "number" ? level : before.volume + Number(by ?? 0);
      const volume = Math.max(0, Math.min(100, Math.round(raw)));
      /** @type {{ volume: number, muted?: boolean }} */
      const fields = { volume };
      // Turning sound up while it is muted means the person wants to hear it.
      const up = typeof level === "number" ? volume > 0 : Number(by ?? 0) > 0;
      if (before.muted && up) fields.muted = false;
      const what = volume === 0 ? "notice.silent" : "notice.volume";
      return change(fields, before, what, from);
    },

    /** @param {unknown} args @param {From} [from] */
    async mute(args, from) {
      const muted = object(args).muted === true;
      const before = await state();
      return change({ muted }, before, muted ? "notice.muted" : "notice.unmuted", from);
    },

    /** @param {unknown} args @param {From} [from] */
    async appearance(args, from) {
      const appearance = object(args).appearance === "dark" ? "dark" : "light";
      const before = await state();
      const what = appearance === "dark" ? "notice.dark" : "notice.light";
      return change({ appearance }, before, what, from);
    },

    /** Undo: put back the volume, mute and appearance a change found. @param {unknown} args */
    async restore(args) {
      const was = object(object(object(args).result).before);
      /** @type {{ volume?: number, muted?: boolean, appearance?: "light" | "dark" }} */
      const fields = {};
      if (typeof was.volume === "number") fields.volume = was.volume;
      if (typeof was.muted === "boolean") fields.muted = was.muted;
      if (was.appearance === "light" || was.appearance === "dark")
        fields.appearance = was.appearance;
      if (Object.keys(fields).length === 0) throw new Error("There is nothing to put back.");
      const before = await state();
      return change(fields, before, "notice.restored", undefined);
    },

    /**
     * Do an act now, naming the invocation it runs for.
     * @param {keyof typeof GROUP} act
     * @param {unknown} args
     * @param {From} [from]
     */
    async act(act, args, from) {
      const to = act === "screenshot" ? object(args).to : undefined;
      return bridge.call("system.act", {
        act,
        ...(typeof to === "string" ? { to } : {}),
        ...(from?.invocationId ? { invocationId: from.invocationId } : {}),
        scope: control([GROUP[act]]),
      });
    },
  };
}

/** What a failed call tells the agent or the person, in words they can act on. */
export function explain(/** @type {any} */ error) {
  const code = error?.code;
  const text = error instanceof Error ? error.message : String(error);
  if (code === "permission_denied" && /did not approve/.test(text))
    return "The person did not approve this. Ask them what to do instead.";
  if (code === "unsupported") return "This computer does not let the desk do that yet.";
  return text;
}

/**
 * What the page says of a failure, in the desk's language; explain() is the English an agent reads.
 * @param {any} error
 * @param {T} t
 */
export function worded(error, t) {
  const code = error?.code;
  const text = error instanceof Error ? error.message : String(error);
  if (code === "permission_denied" && /did not approve/.test(text)) return t("error.declined");
  if (code === "permission_denied") return t("error.denied");
  if (code === "unsupported") return t("error.unsupported");
  return t("error.failed", { why: text });
}
