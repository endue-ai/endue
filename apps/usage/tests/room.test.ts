// @vitest-environment jsdom
// endue.usage.left's `room`: the accounts in order of headroom at the current pace, each saying
// whether it lasts the minutes asked, by the forecast's own arithmetic. Advice, nothing more.
import { afterEach, expect, it, vi } from "vitest";
import { ACCOUNTS, at, CLAUDE, CODEX, limitsOf, window } from "./fixtures";
import { mount } from "./harness";

afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;
const NOW = at(10);
const WORK = "3333333333333333";
const accounts = [...ACCOUNTS, { ...ACCOUNTS[0], id: WORK, label: "work@example.com" }];
const paced = (percent: number, before: number, reset: number) =>
  window({ now: NOW, percent, reset, before: { ago: 30 * MINUTE, percent: before } });

type Left = {
  accounts: Array<{
    account: string;
    windows: Array<{ forecast: { state: string; at?: string } }>;
  }>;
  room: Array<{ account: string; usedPercent: number; reachedAt?: string; lasts?: boolean }>;
};

it("left answers room in order of headroom and says who lasts the minutes asked", async () => {
  const usage = await mount({
    now: NOW,
    accounts,
    limits: [
      // 72, 84 an hour: the limit in 20 minutes, before its reset at 12:00.
      limitsOf(CLAUDE, "claude", [paced(72, 30, at(12))]),
      // 50, 10 an hour: five hours to the limit, past its reset at 13:00. It lasts.
      limitsOf(CODEX, "codex", [{ ...paced(50, 45, at(13)), id: "primary" }]),
      // 40, 40 an hour: the limit in an hour and a half, before its reset at 14:00.
      limitsOf(WORK, "claude", [paced(40, 20, at(14))]),
    ],
  });
  const left = (await usage.invoke("endue.usage.left", { minutes: 60 })) as Left;
  expect(left.room).toEqual([
    { agent: "codex", account: CODEX, label: "~/.codex", usedPercent: 50, lasts: true },
    {
      ...{ agent: "claude", account: WORK, label: "work@example.com", usedPercent: 40 },
      ...{ reachedAt: new Date(at(11, 30)).toISOString(), lasts: true },
    },
    {
      ...{ agent: "claude", account: CLAUDE, label: "person@example.com", usedPercent: 72 },
      ...{ reachedAt: new Date(at(10, 20)).toISOString(), lasts: false },
    },
  ]);
  // The same arithmetic as each window's forecast: lasting is being reached after the minutes.
  for (const one of left.room) {
    const forecast = left.accounts.find((a) => a.account === one.account)?.windows[0]?.forecast;
    expect(forecast?.at, one.account).toBe(one.reachedAt);
    const reached = forecast?.at ? Date.parse(forecast.at) : Number.POSITIVE_INFINITY;
    expect(one.lasts, one.account).toBe(reached > NOW + 60 * MINUTE);
  }
  // Two hours: the other Claude Code account no longer lasts.
  const longer = (await usage.invoke("endue.usage.left", { minutes: 120 })) as Left;
  expect(longer.room.map((one) => one.lasts)).toEqual([true, false, false]);

  // Without minutes, the order and no `lasts`.
  const plain = (await usage.invoke("endue.usage.left")) as Left;
  expect(plain.room.map((one) => one.account)).toEqual([CODEX, WORK, CLAUDE]);
  for (const one of plain.room) expect(one).not.toHaveProperty("lasts");
});

it("an account that is full has no room, and a stale one is left out", async () => {
  const usage = await mount({
    now: NOW,
    accounts,
    limits: [
      limitsOf(CLAUDE, "claude", [window({ now: NOW, percent: 100, reset: at(12) })]),
      limitsOf(WORK, "claude", [
        { ...window({ now: NOW, percent: 10, reset: at(12) }), stale: true, staleReason: "aged" },
      ]),
      limitsOf(CODEX, "codex", [{ ...window({ now: NOW, percent: 90, reset: at(12) }), id: "x" }]),
    ],
  });
  const left = (await usage.invoke("endue.usage.left", { minutes: 1 })) as Left;
  expect(left.room.map((one) => [one.account, one.lasts])).toEqual([
    [CODEX, true],
    [CLAUDE, false],
  ]);
});
