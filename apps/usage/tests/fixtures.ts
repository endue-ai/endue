// What the tests read: the valid vectors of #863 and #864 as the desk's commands answer them, at one
// fixed clock, and the cases they do not hold, built here: a window for each forecast sentence, a
// window with no reset time, and a computer with 20 accounts and 5,000 sessions.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LimitWindow } from "../ui/pace.js";

const vectors = join(import.meta.dirname, "../../../specs/bridge/v0/vectors/valid");
// biome-ignore lint/suspicious/noExplicitAny: a vector's instance, one shape per file.
export const vector = (name: string): any =>
  JSON.parse(readFileSync(join(vectors, `${name}.json`), "utf8")).instance;

/** The vectors' clock: two minutes after Claude Code's newest report. */
export const NOW = Date.parse("2026-11-05T10:00:00Z");

export const ACCOUNTS = vector("agents-accounts-result").accounts;
export const LIMITS = vector("agents-limits-result").limits;
export const PLAN = vector("agents-reporter-plan-result");
/** desk.agents.list's programs: Claude Code can run here, Codex has only its data folder. */
export const AGENTS = vector("agents-list-result").agents.map(
  (one: { id: string; name: string; program?: string }) => ({
    ...{ id: one.id, name: one.name },
    canRun: Boolean(one.program),
  }),
);
export const CLAUDE = ACCOUNTS[0].id as string;
export const CODEX = ACCOUNTS[1].id as string;

/** desk.agents.usage's answer by grouping, each row kept when it falls in the span asked for. */
const ROWS: Record<string, string> = {
  day: "agents-usage-day-result",
  hour: "agents-usage-hour-result",
  session: "agents-usage-session-result",
  model: "agents-usage-model-result",
  project: "agents-usage-project-result",
};
export function usageAnswer({ from, to, groupBy }: { from: string; to: string; groupBy: string }) {
  const name = ROWS[groupBy];
  if (!name) throw new Error(`no vector for ${groupBy}`);
  const [start, end] = [Date.parse(from), Date.parse(to)];
  const { rows, complete } = vector(name);
  return {
    rows: rows.filter(
      (row: { firstAt: string }) =>
        Date.parse(row.firstAt) >= start && Date.parse(row.firstAt) < end,
    ),
    complete,
  };
}

/** A local time on the fixtures' day, as the computer reads it. */
export const at = (hours: number, minutes = 0) => new Date(2026, 10, 5, hours, minutes).getTime();
const iso = (ms: number) => new Date(ms).toISOString();

/**
 * A five-hour window at `now`, used `percent` now, resetting at `reset`, with a reading `ago`
 * milliseconds before at `before` percent.
 */
export function window(o: {
  now: number;
  percent: number;
  reset: number;
  before?: { ago: number; percent: number };
  source?: "session" | "reporter";
}): LimitWindow {
  return {
    ...{ id: "five_hour", label: "5-hour limit", usedPercent: o.percent, windowMinutes: 300 },
    ...{ resetsAt: iso(o.reset), asOf: iso(o.now), source: o.source ?? "reporter", stale: false },
    ...(o.before
      ? { samples: [{ at: iso(o.now - o.before.ago), usedPercent: o.before.percent }] }
      : {}),
  };
}

/** 16:20, 72 percent, 30 percent half an hour before, reset at 17:30: reached at 16:40. */
export const REACHED = { now: at(16, 20), reset: at(17, 30) };
export const reached = window({
  ...REACHED,
  percent: 72,
  before: { ago: 30 * 60_000, percent: 30 },
});
/** 30 percent, 10 an hour, reset in an hour: it lasts. */
export const lasts = window({
  now: at(16, 20),
  percent: 30,
  reset: at(17, 20),
  before: { ago: 30 * 60_000, percent: 25 },
});
/** Two readings five minutes apart: not enough to tell. */
export const unknown = window({
  now: at(16, 20),
  percent: 40,
  reset: at(18, 0),
  before: { ago: 5 * 60_000, percent: 39 },
});

/** One account of `agent` with these windows, as agents.limits answers it. */
export const limitsOf = (account: string, agent: "claude" | "codex", windows: LimitWindow[]) => ({
  agent,
  account,
  windows,
  capability: { tokens: true, limits: true, account: agent === "claude" },
});

/** 20 accounts with 250 sessions each, for the table's speed. */
export function crowd() {
  const accounts = Array.from({ length: 20 }, (_, n) => ({
    ...{
      agent: (n % 2 ? "codex" : "claude") as "claude" | "codex",
      id: n.toString(16).padStart(16, "0"),
    },
    ...{ label: `account-${n}@example.com`, home: `/home/person/.agent-${n}` },
    capability: { tokens: true, limits: true, account: true },
  }));
  const sessions = Array.from({ length: 5000 }, (_, n) => {
    const account = accounts[n % 20] as (typeof accounts)[number];
    return {
      ...{ agent: account.agent, account: account.id, session: `s-${n}`, title: `Session ${n}` },
      ...{ project: `/work/p${n % 37}`, branch: "main", model: n % 3 ? "model-a" : "model-b" },
      ...{
        input: (n * 37) % 1000,
        output: (n * 53) % 700,
        cacheRead: (n * 11) % 900,
        cacheWrite: n % 50,
      },
      ...{
        turns: 1 + (n % 9),
        side: n % 4,
        firstAt: iso(NOW - 3_600_000),
        lastAt: iso(NOW - 60_000),
      },
    };
  });
  return { accounts, sessions };
}
