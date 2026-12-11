// @vitest-environment jsdom
// The notices (#866): each change event is checked against what was told, and what is new goes out
// as one ui.notify in the catalogs' sentences, ending with the account that has the most room.
import { afterEach, expect, it, vi } from "vitest";
import type { LimitWindow } from "../ui/pace.js";
import { ACCOUNTS, AGENTS, at, CLAUDE, CODEX, limitsOf, usageAnswer, window } from "./fixtures";
import { mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;
const NOW = at(10);
const iso = (ms: number) => new Date(ms).toISOString();
/** A second Claude Code account, for the room. */
const WORK = "3333333333333333";
const accounts = [...ACCOUNTS, { ...ACCOUNTS[0], id: WORK, label: "work@example.com" }];
const both = AGENTS.map((one: { id: string }) => ({ ...one, canRun: true }));

/** Claude Code's five hours at `percent`, resetting at `reset`. */
const five = (percent: number, reset = at(12)) => window({ now: NOW, percent, reset });
/** Claude Code's week at `percent`. */
const week = (percent: number): LimitWindow => ({
  ...five(percent, at(10) + 3 * 24 * 60 * MINUTE),
  ...{ id: "seven_day", label: "Weekly limit", windowMinutes: 10080 },
});
const claude = (...windows: LimitWindow[]) => limitsOf(CLAUDE, "claude", windows);
const work = (...windows: LimitWindow[]) => limitsOf(WORK, "claude", windows);
const codex = (...windows: LimitWindow[]) =>
  limitsOf(
    CODEX,
    "codex",
    windows.map((one) => ({ ...one, id: "primary" })),
  );

/** Mount, then move the windows: each step is the core's next answer and one change event. */
async function steps(o: Parameters<typeof mount>[0], ...next: unknown[][]) {
  const usage = await mount({ now: NOW, accounts, ...o });
  const counts = [];
  for (const limits of next) {
    usage.limits(limits);
    usage.emit();
    await pass();
    counts.push(usage.notices.length);
  }
  return { usage, counts };
}

it("a threshold is told once per window period", async () => {
  const { usage, counts } = await steps(
    { limits: [claude(five(78))] },
    [claude(five(81))],
    [claude(five(85))],
    [claude(five(96))],
    // A later reset is a new period: the thresholds can be told again.
    [claude(five(81, at(17)))],
  );
  expect(counts).toEqual([1, 1, 2, 3]);
  expect(usage.notices.map((one) => one.title)).toEqual([
    "Claude Code (person@example.com) is at 81% of its 5-hour limit",
    "Claude Code (person@example.com) is at 96% of its 5-hour limit",
    "Claude Code (person@example.com) is at 81% of its 5-hour limit",
  ]);
  expect(usage.notices[0]).toMatchObject({
    body: "It resets at 12:00. No other account that can run here has room.",
    level: "warning",
  });
  expect(usage.notices[2]?.body).toContain("It resets at 17:00.");
  // What was told is kept, so a restart does not tell it again.
  expect(usage.store.get("notices")).toMatchObject({
    told: { [`${CLAUDE}:five_hour`]: { period: iso(at(17)), marks: ["80"], percent: 81 } },
  });
  const again = await mount({
    now: NOW,
    accounts,
    limits: [claude(five(81, at(17)))],
    store: { notices: usage.store.get("notices") },
  });
  expect(again.notices).toEqual([]);
});

it("a forecast is told once, and only when the limit comes before the reset", async () => {
  // 72 percent, 30 half an hour ago: 84 an hour, the limit in 20 minutes.
  const pace = (reset: number) =>
    window({ now: NOW, percent: 72, reset, before: { ago: 30 * MINUTE, percent: 30 } });
  const { usage, counts } = await steps(
    { limits: [claude(five(60))] },
    [claude(pace(at(12)))],
    [claude(pace(at(12)))],
  );
  expect(counts).toEqual([1, 1]);
  expect(usage.notices[0]).toMatchObject({
    title: "Claude Code (person@example.com) reaches its 5-hour limit at 10:20 at this pace",
    level: "warning",
  });
  expect(usage.notices[0]?.body).toMatch(/^That is 1 hour 40 minutes before it resets at 12:00\. /);

  // Reset in ten minutes: the limit is not reached first.
  const soon = await steps({ limits: [claude(five(60))] }, [claude(pace(at(10, 10)))]);
  expect(soon.counts).toEqual([0]);
  // With warn-ahead at 0 there is no forecast notice.
  const off = await steps(
    { limits: [claude(five(60))], settings: { "endue.usage.warn-ahead": 0 } },
    [claude(pace(at(12)))],
  );
  expect(off.counts).toEqual([0]);
});

it("two windows crossing in one change make one notice that lists both", async () => {
  const { usage, counts } = await steps({ limits: [claude(five(70), week(70))] }, [
    claude(five(85), week(82)),
  ]);
  expect(counts).toEqual([1]);
  expect(usage.notices[0]).toMatchObject({
    title: "2 limits are running out",
    body:
      "Claude Code (person@example.com): 5-hour limit at 85%. " +
      "Claude Code (person@example.com): Weekly limit at 82%. " +
      "No other account that can run here has room.",
    level: "warning",
  });
});

it("a notice ends with the account that has the most room, or says none has", async () => {
  const limits = (percent: number) => [
    claude(five(percent)),
    work(five(30, at(14))),
    codex(five(5, Date.parse("2026-11-07T12:00:00Z"))),
  ];
  // Codex has the most room, but cannot run here: the other Claude Code account is named.
  const here = await steps({ limits: limits(78) }, limits(81));
  expect(here.usage.notices[0]?.body).toBe(
    "It resets at 12:00. Claude Code (work@example.com) is at 30%, resetting at 14:00.",
  );
  // With Codex able to run, it is: its reset is on another day.
  const there = await steps({ limits: limits(78), agents: both }, limits(81));
  expect(there.usage.notices[0]?.body).toBe(
    "It resets at 12:00. Codex (~/.codex) is at 5%, resetting Saturday.",
  );
  // An account with no fresh window has no room to name.
  const stale = { ...five(10, at(14)), stale: true, staleReason: "aged" as const };
  const none = await steps({ limits: [claude(five(78)), work(stale)] }, [
    claude(five(81)),
    work(stale),
  ]);
  expect(none.usage.notices[0]?.body).toBe(
    "It resets at 12:00. No other account that can run here has room.",
  );
  // The programs come from desk.agents.list, asked when a notice is told.
  expect(here.usage.calls.filter((call) => call.id === "desk.agents.list")).toHaveLength(1);
});

it("a reset is told only when its setting is on", async () => {
  const moves = [[claude(five(85))], [claude(five(2, at(17)))], [claude(five(3, at(17)))]];
  const quiet = await steps({ limits: [claude(five(70))] }, ...moves);
  expect(quiet.counts).toEqual([1, 1, 1]);

  const told = await steps(
    { limits: [claude(five(70))], settings: { "endue.usage.notice-reset": true } },
    ...moves,
  );
  expect(told.counts).toEqual([1, 2, 2]);
  expect(told.usage.notices[1]).toEqual({
    title: "Claude Code (person@example.com): the 5-hour limit has reset",
    body: "Work can go to this account again.",
    level: "info",
    at: NOW,
  });
  // A window that stayed under the lowest threshold says nothing when it resets.
  const low = await steps(
    { limits: [claude(five(70))], settings: { "endue.usage.notice-reset": true } },
    [claude(five(2, at(17)))],
  );
  expect(low.counts).toEqual([0]);
});

it("off, or with no change, nothing is sent for an hour", async () => {
  const moves = [[claude(five(81))], [claude(five(96))], [claude(five(5, at(17)))]];
  const off = await steps(
    { limits: [claude(five(78))], settings: { "endue.usage.notices": false } },
    ...moves,
  );
  expect(off.counts).toEqual([0, 0, 0]);
  expect(off.usage.store.has("notices")).toBe(false);

  // On, past the thresholds at start: told once at start, then an hour with no event asks nothing.
  const usage = await mount({ now: NOW, accounts, limits: [claude(five(90))] });
  expect(usage.notices).toHaveLength(1);
  const calls = usage.host.calls.length;
  await pass(60 * MINUTE, 10_000);
  expect(usage.host.calls.length).toBe(calls);
  expect(usage.notices).toHaveLength(1);
});

it("notices are catalog sentences and name no session or folder unless asked", async () => {
  // The session that used the most in the last half hour, as desk.agents.usage answers it.
  const busy = (args: Record<string, unknown>) =>
    args.groupBy === "session" && args.account
      ? {
          rows: usageAnswer({
            from: "2026-11-03T00:00:00Z",
            to: "2026-11-06T00:00:00Z",
            groupBy: "session",
          })
            .rows.filter((row: { account: string }) => row.account === args.account)
            .map((row: object) => ({ ...row, firstAt: iso(NOW - 20 * MINUTE) })),
          complete: true,
        }
      : usageAnswer(args as never);
  const secret = /Fix the flaky upload test|Tidy the site styles|\/work\//;

  const ko = await steps({ limits: [claude(five(78))], language: "ko", usage: busy }, [
    claude(five(81)),
  ]);
  expect(ko.usage.notices[0]).toMatchObject({
    title: "Claude Code(person@example.com) 5-hour limit: 81% 사용",
    body: "12:00에 초기화됩니다. 이 컴퓨터에서 실행할 수 있는 다른 계정 중 여유가 있는 계정이 없습니다.",
  });
  const en = await steps({ limits: [claude(five(78))], usage: busy }, [claude(five(81))]);
  for (const notice of [...ko.usage.notices, ...en.usage.notices])
    expect(`${notice.title} ${notice.body}`).not.toMatch(secret);
  const detailed = (calls: typeof en.usage.calls) =>
    calls.filter((call) => call.id === "desk.agents.usage" && call.args.account);
  expect(detailed(en.usage.calls)).toEqual([]);

  const detail = await steps(
    { limits: [claude(five(78))], usage: busy, settings: { "endue.usage.notice-detail": true } },
    [claude(five(81))],
  );
  expect(detail.usage.notices[0]?.body).toBe(
    "It resets at 12:00. No other account that can run here has room. " +
      "Most used in the last 30 minutes: Fix the flaky upload test in /work/app.",
  );
  expect(detailed(detail.usage.calls).map((call) => call.args)).toEqual([
    { from: iso(at(9, 30)), to: iso(NOW), groupBy: "session", account: CLAUDE },
  ]);
});
