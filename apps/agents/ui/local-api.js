// The local side's one door to the core: agents.* (specs/bridge/v0/agents.schema.json, ADR 0110),
// every call under agents:manage. A refusal is asked for once (perm.request) and the call tried
// again; a desk that looks for no agent programs answers `unsupported`, which the Home shows as the
// local side being unavailable, not as an error. An "Allow once" answer allows one call: inside a
// read (several calls for one look, `read`) it goes to the call that asked, and the others go
// without, not asking again; the person's next look asks again.

import { t } from "./say.js";

/** The scope every agents.* call carries. */
export const AGENTS = /** @type {const} */ ({ permission: "agents:manage" });

/**
 * @typedef {import("@endue-ai/bridge").LocalAgent} LocalAgent
 * @typedef {import("@endue-ai/bridge").LocalAgentSession} LocalAgentSession
 * @typedef {import("@endue-ai/bridge").LocalAgentMessage} LocalAgentMessage
 * @typedef {import("@endue-ai/bridge").LocalAgentRun} LocalAgentRun
 * @typedef {import("@endue-ai/bridge").LocalAgentRunData} LocalAgentRunData
 * @typedef {import("@endue-ai/bridge").LocalAgentAccess} LocalAgentAccess
 * @typedef {{ call(method: string, params: unknown): Promise<any>, onEvent(listener: (event: any) => void): () => void }} Bridge
 * @typedef {"unavailable" | "denied" | "missing" | "failed"} LocalProblem
 */

/** A failed agents.* call, with what kind of failure it was and the message that says it, if one does. */
export class LocalError extends Error {
  /** @param {string} message @param {LocalProblem} kind @param {string} [said] */
  constructor(message, kind, said) {
    super(message);
    this.name = "LocalError";
    this.kind = kind;
    this.said = said;
  }
}

/** @param {unknown} error */
export const codeOf = (error) => /** @type {{ code?: string }} */ (error)?.code ?? "error";

/** A bridge error's own words, without the "method: code: " the client puts first. */
export const whyOf = (/** @type {unknown} */ error) =>
  (error instanceof Error ? error.message : String(error)).replace(/^[a-z.]+: [a-z_]+: /, "");

/** The core's error in the app's words; the core's own stays as its cause. @param {unknown} error */
const said = (error) => Object.assign(toldBy(error), { cause: error });

/** @param {unknown} error */
function toldBy(error) {
  const code = codeOf(error);
  if (code === "unsupported")
    return new LocalError(
      "This desk does not look for agent programs.",
      "unavailable",
      "side.local.unavailable",
    );
  if (code === "permission_denied")
    return new LocalError(
      "Not allowed to see the agent programs on this computer.",
      "denied",
      "side.local.denied",
    );
  if (code === "not_found") return new LocalError(whyOf(error), "missing");
  return new LocalError(whyOf(error) || code, "failed");
}

/** @param {{ bridge: Bridge }} ctx */
export function createLocalApi({ bridge }) {
  /** The answer being waited for: false, or how long the grant lasts. @type {Promise<false | string> | undefined} */
  let asking;
  let refused = false;
  /** Reads going on, and whether one of them was given an "Allow once" that is spent now. */
  let reads = 0;
  let spent = false;

  /** One call; a refusal asks the person once, then tries again. */
  const call = async (/** @type {string} */ method, /** @type {object} */ params = {}) => {
    const request = () => bridge.call(method, { ...params, scope: AGENTS });
    try {
      return await request();
    } catch (error) {
      if (codeOf(error) !== "permission_denied" || refused || spent) throw said(error);
    }
    const asker = asking === undefined;
    asking ??= bridge
      .call("perm.request", {
        permission: AGENTS,
        reason: t("permission.reason"),
      })
      .then((/** @type {{ granted?: boolean, grant?: { duration?: string } }} */ decision) =>
        decision.granted === true ? (decision.grant?.duration ?? "session") : false,
      )
      .catch(() => /** @type {false} */ (false))
      .finally(() => {
        asking = undefined;
      });
    const answer = await asking;
    if (!answer) {
      refused = true;
      throw said({ code: "permission_denied" });
    }
    // Allowed once: that one call is the asker's; the rest of this read goes without.
    if (answer === "once" && reads > 0) spent = true;
    if (answer === "once" && !asker) throw said({ code: "permission_denied" });
    try {
      return await request();
    } catch (error) {
      throw said(error);
    }
  };

  return {
    /** The person asked to try again: a refusal may be asked about once more. */
    again() {
      refused = false;
      spent = false;
    },
    /**
     * Several calls for one look (the Home's read): an "Allow once" given while it runs is not asked
     * for again until it ends.
     * @template T @param {() => Promise<T>} work @returns {Promise<T>}
     */
    async read(work) {
      reads++;
      try {
        return await work();
      } finally {
        if (--reads === 0) spent = false;
      }
    },
    /** The agents found on this computer. @returns {Promise<LocalAgent[]>} */
    list: async () => (await call("agents.list")).agents,
    /**
     * One agent's sessions, the most recently active first.
     * @param {string} agent @param {{ limit?: number, query?: string, offset?:number }} [options]
     * @returns {Promise<{ sessions: LocalAgentSession[], total: number }>}
     */
    sessions: (agent, options = {}) => call("agents.sessions", { agent, ...options }),
    /**
     * A session's last turns.
     * @param {string} agent @param {string} sessionId @param {number} [limit]
     * @returns {Promise<{ session: LocalAgentSession, messages: LocalAgentMessage[], truncated: boolean }>}
     */
    transcript: (agent, sessionId, limit = 200) =>
      call("agents.transcript", { agent, sessionId, limit }),
    /**
     * Ask the agent: resumes `sessionId` when given. Resolves with the run as it starts.
     * @param {{ agent: string, prompt: string, sessionId?: string, cwd?: string, access?: LocalAgentAccess, model?: string }} ask
     * @returns {Promise<LocalAgentRun>}
     */
    ask: async (ask) => (await call("agents.ask", ask)).run,
    /** End a run that is going on. @param {string} runId @returns {Promise<LocalAgentRun>} */
    stop: async (runId) => (await call("agents.stop", { runId })).run,
    /** The runs the core keeps, the newest first. @returns {Promise<LocalAgentRun[]>} */
    runs: async () => (await call("agents.runs")).runs,
    /**
     * Hear each step of every run, and every import.
     * @param {(event: { kind: "run", data: LocalAgentRunData } | { kind: "changed", agent: string }) => void} listener
     */
    onEvent: (listener) =>
      bridge.onEvent((/** @type {{ event: string, data: any }} */ event) => {
        if (event.event === "agents.run") listener({ kind: "run", data: event.data });
        else if (event.event === "agents.changed")
          listener({ kind: "changed", agent: event.data.agent });
      }),
  };
}

/** @typedef {ReturnType<typeof createLocalApi>} LocalApi */
