// endue.system (ADR 0470): the computer itself through system.*, as agent commands and as the page's
// controls, which run the same functions. A change to the sound or the appearance answers the state
// before and after, lands on the desk's undo stack (`endue.system.restore`), and, when an agent made
// it, is told on a notice whose Undo puts it back. An act names the invocation it runs for, so the
// core gives it the agent's tier: a lock the person's line did not ask for waits for them, and a
// restart was held for their approval before it reached the app. Picking the output device or the
// input source (ADR 0660) is a change like the volume: it answers before and after and has an Undo.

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
export const CHANGES = ["volume", "mute", "appearance", "output", "input-source"];

/**
 * @typedef {{ id: string, name: string }} Choice
 * @typedef {{ current?: string, devices: Choice[] }} Outputs
 * @typedef {{ current?: string, sources: Choice[] }} InputSources
 * @typedef {{ volume?: number, muted?: boolean, appearance?: "light" | "dark", output?: string,
 *   inputSource?: string }} Fields
 */

/**
 * @typedef {{ volume: number, muted: boolean, appearance: "light" | "dark",
 *   power?: { battery: boolean, charge?: number, charging?: boolean, minutesLeft?: number },
 *   outputs?: Outputs, inputSources?: InputSources }} State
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
   * Set `fields`, then say so on a notice with Undo when an agent did.
   * @param {Fields} fields
   * @param {State} before
   * @param {string} what  the notice's message id
   * @param {From | undefined} from
   */
  async function change(fields, before, what, from) {
    const groups = [];
    const sound = [fields.volume, fields.muted, fields.output].some((f) => f !== undefined);
    if (sound) groups.push("sound");
    if (fields.appearance !== undefined || fields.inputSource !== undefined)
      groups.push("appearance");
    /** @type {State} */
    const after = await bridge.call("system.set", { ...fields, scope: control(groups) });
    shown(after);
    const result = { before, after };
    if (fromAgent(from)) {
      const words = { agent: agentName(from), volume: after.volume, name: picked(fields, after) };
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

    /**
     * Pick an output device (`output`) or an input source (`inputSource`) by its id; where the
     * system has no way, the pane to offer.
     * @param {"output" | "inputSource"} field
     * @param {unknown} args
     * @param {From} [from]
     */
    async pick(field, args, from) {
      const id = object(args).id;
      if (typeof id !== "string" || !id) throw new Error("Give the id system.state lists.");
      const before = await state();
      const what = field === "output" ? "notice.output" : "notice.inputSource";
      try {
        return await change({ [field]: id }, before, what, from);
      } catch (error) {
        if (object(error).code !== "unsupported") throw error;
        return { unsupported: true, pane: field === "output" ? "sound" : "keyboard" };
      }
    },

    /** Undo: put back what a change found. @param {unknown} args */
    async restore(args) {
      const result = object(object(args).result);
      const [was, then] = [object(result.before), object(result.after)];
      /** @type {Fields} */
      const fields = {};
      if (typeof was.volume === "number") fields.volume = was.volume;
      if (typeof was.muted === "boolean") fields.muted = was.muted;
      if (was.appearance === "light" || was.appearance === "dark")
        fields.appearance = was.appearance;
      // An output or input source only when the change moved it.
      const output = object(was.outputs).current;
      if (typeof output === "string" && output !== object(then.outputs).current)
        fields.output = output;
      const source = object(was.inputSources).current;
      if (typeof source === "string" && source !== object(then.inputSources).current)
        fields.inputSource = source;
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

/** The name of the output or input source `fields` picked, as `state` lists it. */
function picked(/** @type {Fields} */ fields, /** @type {State} */ state) {
  const [id, list] = fields.output
    ? [fields.output, state.outputs?.devices]
    : [fields.inputSource, state.inputSources?.sources];
  return list?.find((choice) => choice.id === id)?.name ?? id ?? "";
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
