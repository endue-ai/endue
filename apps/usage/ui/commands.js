// What Usage answers agents, read-only: endue.usage.left, each window with how much is used, when
// it resets, the burn rate and the forecast, and `room`: the accounts in order of headroom at the
// current pace, each saying whether it lasts the minutes asked; and endue.usage.summary,
// desk.agents.usage's own answer. Both ask the core when called, and both are advice.
import { gaugeOf } from "./pace.js";
import { lasts, roomOf } from "./room.js";

/**
 * @param {{ source: import("./source.js").Source, clock: { now(): number } }} deps
 */
export function createCommands({ source, clock }) {
  /** @param {Record<string, unknown>} [args] */
  async function left(args = {}) {
    const ask = {
      ...(typeof args.agent === "string" ? { agent: args.agent } : {}),
      ...(typeof args.account === "string" ? { account: args.account } : {}),
    };
    const [limits, accounts] = await Promise.all([source.limits(ask), source.accounts()]);
    const labels = new Map(
      accounts.map((/** @type {{ id: string, label: string }} */ one) => [one.id, one.label]),
    );
    const now = clock.now();
    const minutes =
      typeof args.minutes === "number" && args.minutes > 0 ? Math.floor(args.minutes) : undefined;
    const room = roomOf(limits, now).map((one) => ({
      ...{ agent: one.agent, account: one.account, label: labels.get(one.account) ?? one.account },
      usedPercent: one.gauge.percent,
      ...(one.reachedAt === undefined ? {} : { reachedAt: new Date(one.reachedAt).toISOString() }),
      ...(minutes === undefined ? {} : { lasts: lasts(one, now, minutes) }),
    }));
    return {
      accounts: limits.map((/** @type {import("./app.js").AccountLimits} */ one) => ({
        ...{
          agent: one.agent,
          account: one.account,
          label: labels.get(one.account) ?? one.account,
        },
        windows: one.windows.map((window) => {
          const gauge = gaugeOf(window, now);
          const forecast = gauge.forecast ?? { state: "unknown" };
          return {
            ...{ id: window.id, label: window.label, usedPercent: window.usedPercent },
            ...(window.resetsAt ? { resetsAt: window.resetsAt } : {}),
            stale: gauge.stale !== undefined,
            ...(gauge.burn === undefined ? {} : { burnPerHour: Math.round(gauge.burn * 10) / 10 }),
            forecast:
              forecast.state === "reached"
                ? { state: "reached", at: new Date(forecast.at).toISOString() }
                : { state: forecast.state },
          };
        }),
      })),
      room,
    };
  }

  /** @param {Record<string, unknown>} args */
  const summary = (args) => source.usage({ from: args.from, to: args.to, groupBy: args.groupBy });

  return {
    "endue.usage.left": left,
    "endue.usage.summary": summary,
  };
}
