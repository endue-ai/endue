// What Usage reads, and only reads: the local agents' accounts, usage, limits, the reporter's plan,
// the runs and which programs can run, through the desk's read-only commands (#863, #864), and the
// two change events. It runs no timer
// against the core. A refusal is asked about once; the reporter's install and remove are run only
// from the person's press (reporter.js).

export const READS = /** @type {const} */ ({
  accounts: "desk.agents.accounts",
  usage: "desk.agents.usage",
  limits: "desk.agents.limits",
  reporter: "desk.agents.reporter",
  runs: "desk.agents.runs",
  agents: "desk.agents.list",
});
export const WRITES = /** @type {const} */ ({
  install: "desk.agents.reporter-install",
  remove: "desk.agents.reporter-remove",
});
export const EVENTS = /** @type {const} */ (["agents.usage.changed", "agents.limits.changed"]);

/** Codes that mean the desk serves no local agents. */
const OFF = new Set(["unsupported", "unknown_command", "not_found"]);
const DENIED = "permission_denied";

/** Why a read failed, as the page says it. @param {unknown} error */
export function why(error) {
  const code = /** @type {{ code?: string }} */ (error)?.code;
  if (code === DENIED) return "denied";
  return code && OFF.has(code) ? "off" : "failed";
}

/**
 * @param {any} ctx the SDK's context
 * @param {{ reason: string, onChange: (kind: "usage" | "limits") => void }} o `reason` is what the
 *   person reads when asked for the grants.
 */
export function createSource(ctx, { reason, onChange }) {
  /** @type {Promise<boolean> | undefined} */
  let asking;
  let refused = false;
  /** @type {(() => void) | undefined} */
  let off;

  /** Ask the person once for the grants the manifest declares; whether they were given. */
  function ask() {
    if (refused) return Promise.resolve(false);
    asking ??= (async () => {
      const reads = { permission: "cmd:invoke", ids: [...Object.values(READS)] };
      const events = { permission: "events:subscribe", names: [...EVENTS] };
      for (const permission of [reads, events]) {
        const { granted } = await ctx.perm.request(permission, reason);
        if (!granted) {
          refused = true;
          return false;
        }
      }
      return true;
    })().finally(() => {
      asking = undefined;
    });
    return asking;
  }

  /** @template T @param {() => Promise<T>} step @returns {Promise<T>} */
  async function granted(step) {
    try {
      return await step();
    } catch (error) {
      if (why(error) !== "denied" || !(await ask())) throw error;
      return step();
    }
  }

  /** @param {string} id @param {Record<string, unknown>} [args] */
  const run = (id, args) => granted(() => ctx.commands.run(id, args));

  return {
    run,
    accounts: async () => (await run(READS.accounts)).accounts ?? [],
    limits: async (/** @type {Record<string, unknown>} */ args = {}) =>
      (await run(READS.limits, args)).limits ?? [],
    usage: (/** @type {Record<string, unknown>} */ args) => run(READS.usage, args),
    /** The newest runs, as desk.agents.runs answers them. */
    runs: async () => (await run(READS.runs)).runs ?? [],
    /** The programs found, each with whether it can run here. @returns {Promise<Array<{ id: string, canRun?: boolean }>>} */
    agents: async () => (await run(READS.agents)).agents ?? [],
    plan: (/** @type {string} */ agent, /** @type {string} */ account) =>
      run(READS.reporter, { agent, account }),
    /** Hear the two events from now on. */
    async listen() {
      if (off) return;
      off = await granted(() =>
        ctx.events.subscribe([...EVENTS], (/** @type {{ event: string }} */ event) =>
          onChange(event.event === EVENTS[0] ? "usage" : "limits"),
        ),
      );
    },
    /** Try again after a refusal, on the person's press. */
    again() {
      refused = false;
    },
    close() {
      off?.();
      off = undefined;
    },
  };
}

/** @typedef {ReturnType<typeof createSource>} Source */
