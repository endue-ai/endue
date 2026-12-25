// @vitest-environment jsdom
// What Usage answers agents: each window with used, reset, burn rate and forecast, for every account
// or the one named; and desk.agents.usage's own rows for a span and a grouping.
import { afterEach, expect, it, vi } from "vitest";
import { CLAUDE, CODEX, usageAnswer } from "./fixtures";
import { mount } from "./harness";

afterEach(() => vi.useRealTimers());

it("left and summary answer agents", async () => {
  const usage = await mount();
  const left = await usage.invoke("endue.usage.left");
  expect(left).toEqual({
    accounts: [
      {
        ...{ agent: "claude", account: CLAUDE, label: "person@example.com" },
        windows: [
          {
            ...{ id: "five_hour", label: "5-hour limit", usedPercent: 23.5 },
            ...{ resetsAt: "2026-11-05T12:00:00Z", stale: false, burnPerHour: 8.1 },
            forecast: { state: "lasts" },
          },
          {
            ...{ id: "seven_day", label: "Weekly limit", usedPercent: 41.2 },
            ...{ resetsAt: "2026-11-05T09:00:00Z", stale: true },
            forecast: { state: "unknown" },
          },
        ],
      },
      {
        ...{ agent: "codex", account: CODEX, label: "~/.codex" },
        windows: [
          {
            ...{ id: "primary", label: "5-hour limit", usedPercent: 14.5 },
            ...{ resetsAt: "2026-11-05T13:20:00Z", stale: false },
            forecast: { state: "unknown" },
          },
          {
            ...{ id: "secondary", label: "Weekly limit", usedPercent: 4.5, stale: false },
            forecast: { state: "unknown" },
          },
        ],
      },
    ],
    // No pace reaches a limit: the most room first, by percent used.
    room: [
      { agent: "codex", account: CODEX, label: "~/.codex", usedPercent: 14.5 },
      { agent: "claude", account: CLAUDE, label: "person@example.com", usedPercent: 23.5 },
    ],
  });
  // One program, or one account.
  const codex = (await usage.invoke("endue.usage.left", { agent: "codex" })) as {
    accounts: unknown[];
  };
  expect(codex.accounts).toHaveLength(1);
  const mine = (await usage.invoke("endue.usage.left", { account: CLAUDE })) as {
    accounts: Array<{ account: string }>;
  };
  expect(mine.accounts.map((one) => one.account)).toEqual([CLAUDE]);
  expect(usage.calls.filter((call) => call.id === "desk.agents.limits").at(-1)?.args).toEqual({
    account: CLAUDE,
  });

  // The summary is the core's answer as it is.
  const span = { from: "2026-11-03T00:00:00Z", to: "2026-11-05T00:00:00Z", groupBy: "model" };
  expect(await usage.invoke("endue.usage.summary", span)).toEqual(usageAnswer(span));
  expect(usage.calls.at(-1)).toEqual({ id: "desk.agents.usage", args: span });
});
