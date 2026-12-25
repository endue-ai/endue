// Usage's state: what the core last answered and what the person chose to see. It reads on start and
// again only when a change event says so, one read at a time; a choice that needs other rows (a span,
// the project grouping) reads those. Gauges are worked out from it on the clock when drawn.
import { why } from "./source.js";
import { spanOf } from "./spans.js";

/**
 * @typedef {import("./history.js").UsageRow} UsageRow
 * @typedef {import("./history.js").Grouping} Grouping
 * @typedef {import("./spans.js").SpanName} SpanName
 * @typedef {import("./pace.js").LimitWindow} LimitWindow
 * @typedef {{ agent: "claude" | "codex", id: string, label: string, organisation?: string,
 *   home: string, plan?: string, capability: { tokens: boolean, limits: boolean, account: boolean } }} Account
 * @typedef {{ agent: Account["agent"], account: string, windows: LimitWindow[], plan?: string,
 *   credits?: { balance?: string, unlimited?: boolean }, capability: Account["capability"] }} AccountLimits
 * @typedef {{ supported: boolean, installed: boolean, path?: string, exists?: boolean,
 *   before?: string, after?: string }} Plan
 * @typedef {"loading" | "ready" | "none" | "off" | "denied" | "failed"} Status
 * @typedef {{ model: UsageRow[], session: UsageRow[], hour: UsageRow[], project?: UsageRow[],
 *   complete: boolean, countedThrough?: string }} Usage
 * @typedef {{ runId: string, agent: Account["agent"], state: string, prompt?: string,
 *   limit?: { window?: string, resetsAt?: string } }} Run
 * @typedef {{ code?: string, message?: string, at: number }} Failure
 */

/**
 * @param {{
 *   source: import("./source.js").Source,
 *   clock: { now(): number },
 *   onUpdate: () => void,
 * }} deps
 */
export function createUsage({ source, clock, onUpdate }) {
  const state = {
    /** @type {Status} */
    status: "loading",
    /** @type {Account[]} */
    accounts: [],
    /** @type {Map<string, AccountLimits>} */
    limits: new Map(),
    /** @type {Map<string, Plan>} */
    plans: new Map(),
    /** @type {Usage | undefined} */
    usage: undefined,
    /** The newest runs of the local agents. @type {Run[]} */
    runs: [],
    /** When the usage was last read. */
    readAt: 0,
    /** @type {SpanName} */
    span: "week",
    /** @type {Grouping} */
    grouping: "program",
    /** One account's history, or every account's. @type {string | undefined} */
    account: undefined,
    /** The last read that failed, as the core said it, for the error's details. @type {Failure | undefined} */
    failure: undefined,
  };
  /** @type {Promise<void> | undefined} */
  let running;
  /** What to read once the read under way is over. @type {Set<"usage" | "limits" | "all">} */
  const owed = new Set();

  const span = () => spanOf(state.span, clock.now());

  /** The usage rows of the span, as many groupings as the page shows. */
  async function readUsage() {
    const { from, to } = span();
    const ask = (/** @type {string} */ groupBy) => source.usage({ from, to, groupBy });
    const project = state.grouping === "project";
    const [model, session, hour, projects] = await Promise.all([
      ask("model"),
      ask("session"),
      ask("hour"),
      project ? ask("project") : undefined,
    ]);
    state.usage = {
      ...{ model: model.rows, session: session.rows, hour: hour.rows },
      ...(projects ? { project: projects.rows } : {}),
      complete: Boolean(model.complete && session.complete && hour.complete),
      ...(model.countedThrough ? { countedThrough: model.countedThrough } : {}),
    };
    state.readAt = clock.now();
  }

  async function readLimits() {
    const limits = await source.limits();
    state.limits = new Map(limits.map((one) => [one.account, one]));
  }

  /** The runs; a desk that lists none is no reason to fail the page. */
  async function readRuns() {
    state.runs = await source.runs().catch(() => []);
  }

  async function readPlans() {
    const plans = await Promise.all(
      state.accounts.map(async (account) => {
        if (account.agent !== "claude") return undefined;
        const plan = await source.plan(account.agent, account.id).catch(() => undefined);
        return plan ? /** @type {const} */ ([account.id, plan]) : undefined;
      }),
    );
    state.plans = new Map(plans.filter((one) => one !== undefined));
  }

  /** @param {"usage" | "limits" | "all"} what */
  async function read(what) {
    if (what === "limits") return readLimits();
    if (what === "all") {
      state.accounts = await source.accounts();
      if (state.accounts.length === 0) {
        state.status = "none";
        return;
      }
      await Promise.all([readLimits(), readUsage(), readPlans(), readRuns()]);
      return;
    }
    state.accounts = await source.accounts();
    await Promise.all([readUsage(), readRuns()]);
  }

  /** Read `what` now, or after the read under way. @param {"usage" | "limits" | "all"} what */
  function refresh(what) {
    owed.add(what);
    running ??= (async () => {
      while (owed.size > 0) {
        const next = owed.has("all") || state.status !== "ready" ? "all" : [...owed][0];
        if (next === "all") owed.clear();
        else owed.delete(/** @type {"usage" | "limits"} */ (next));
        try {
          await read(/** @type {"usage" | "limits" | "all"} */ (next));
          if (state.accounts.length > 0) state.status = "ready";
          state.failure = undefined;
        } catch (error) {
          state.status = why(error);
          const { code, message } = /** @type {{ code?: unknown, message?: unknown }} */ (
            error ?? {}
          );
          state.failure = {
            ...(typeof code === "string" ? { code } : {}),
            ...(typeof message === "string" && message ? { message } : {}),
            at: clock.now(),
          };
        }
        onUpdate();
      }
    })().finally(() => {
      running = undefined;
    });
    return running;
  }

  return {
    state,
    span,
    refresh,
    /** Read the plans again, after the reporter was installed or removed. */
    async plans() {
      await readPlans().catch(() => undefined);
      onUpdate();
    },
    /** @param {SpanName} name */
    choose(name) {
      if (state.span === name) return Promise.resolve();
      state.span = name;
      return refresh("usage");
    },
    /** @param {Grouping} grouping */
    group(grouping) {
      if (state.grouping === grouping) return Promise.resolve();
      state.grouping = grouping;
      if (grouping === "project" && !state.usage?.project) return refresh("usage");
      onUpdate();
      return Promise.resolve();
    },
    /** @param {string | undefined} account */
    pick(account) {
      state.account = account;
      onUpdate();
    },
    /** Whether a read is under way. */
    busy: () => running !== undefined,
  };
}

/** @typedef {ReturnType<typeof createUsage>} Usage */
