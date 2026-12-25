// The accounts as the page shows them at a moment: each with its gauges, its tightest window, the
// tokens it used in the span and the reporter's plan, grouped by program.
import { only, totals } from "./history.js";
import { gaugeOf, tightest } from "./pace.js";

/** The programs, in the order the page lists them. */
export const PROGRAMS = /** @type {const} */ (["claude", "codex"]);

/**
 * @typedef {import("./app.js").Account} Account
 * @typedef {{
 *   account: Account, agent: Account["agent"], id: string, label: string, plan?: string,
 *   capability: Account["capability"], gauges: import("./pace.js").Gauge[],
 *   tightest: import("./pace.js").Gauge | undefined, tokens: number,
 *   reporter: import("./app.js").Plan | undefined,
 * }} Board
 */

/**
 * @param {import("./app.js").Usage["state"]} state
 * @param {number} now
 * @returns {Board[]}
 */
export function boardOf(state, now) {
  const rows = state.usage?.model ?? [];
  return state.accounts.map((account) => {
    const limits = state.limits.get(account.id);
    const gauges = (limits?.windows ?? []).map((window) => gaugeOf(window, now));
    const plan = limits?.plan ?? account.plan;
    return {
      ...{ account, agent: account.agent, id: account.id, label: account.label },
      ...(plan ? { plan } : {}),
      capability: limits?.capability ?? account.capability,
      ...{ gauges, tightest: tightest(gauges), tokens: totals(only(rows, account.id)).total },
      reporter: state.plans.get(account.id),
    };
  });
}

/** The accounts by program, the programs in their order. @param {Board[]} board */
export function byProgram(board) {
  return PROGRAMS.map((agent) => ({
    agent,
    accounts: board.filter((one) => one.agent === agent),
  })).filter(({ accounts }) => accounts.length > 0);
}
