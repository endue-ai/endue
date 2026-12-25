/**
 * The local agents' accounts, counted usage and limit windows on the browser stub (#863, #864;
 * dev pages, tests, fixture screenshots; never shipped): one Claude Code and one Codex account, a
 * week of turns before the epoch, grouped as agents.usage groups them, and each account's windows
 * as the epoch's readings state them. The reporter is installed in memory only.
 */
import type {
  AccountLimits,
  AgentsReporterPlanResult,
  AgentsUsageResult,
  LocalAgentAccount,
  LocalAgentId,
  UsageRow,
} from "@endue-ai/bridge";
import type { LocalLimitsAsk, LocalUsageAsk } from "./local-agent-types";

const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

interface Turn {
  agent: LocalAgentId;
  session: string;
  at: number;
  model: string;
  project: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  side: boolean;
}

export function sampleAccounts(): LocalAgentAccount[] {
  return [
    {
      agent: "claude",
      id: "1111111111111111",
      label: "you@example.com",
      organisation: "Example Studio",
      home: "/Users/you/.claude",
      capability: { tokens: true, limits: true, account: true },
    },
    {
      agent: "codex",
      id: "2222222222222222",
      label: "~/.codex",
      home: "/Users/you/.codex",
      plan: "pro",
      capability: { tokens: true, limits: true, account: false },
    },
  ];
}

/** Three turns an hour on and off through the week before `epoch`, in both programs. */
export function sampleTurns(epoch: number): Turn[] {
  const turns: Turn[] = [];
  for (let h = 1; h <= 24 * 7; h += 1) {
    const at = epoch - h * HOUR;
    if (h % 24 > 14) continue;
    const claude = h % 3 !== 0;
    const n = h % 5;
    turns.push({
      agent: claude ? "claude" : "codex",
      session: claude
        ? `5b1c2d3e-0000-4000-8000-00000000000${1 + (h % 2)}`
        : `019a7f00-0000-4000-8000-00000000000${1 + (h % 2)}`,
      at,
      model: claude ? (n === 0 ? "claude-sonnet-5-5" : "claude-opus-5-5") : "gpt-6-codex",
      project: `/Users/you/work/${["atlas", "harbor", "lumen"][h % 3]}`,
      input: 400 + n * 120,
      output: 900 + n * 300,
      cacheRead: 20_000 + n * 4_000,
      cacheWrite: claude ? 1_500 : 0,
      ...(claude ? {} : { reasoning: 200 + n * 40 }),
      side: claude && n === 4,
    });
  }
  return turns;
}

function key(turn: Turn, ask: LocalUsageAsk, offset: number): string {
  switch (ask.groupBy) {
    case "day":
      return iso(turn.at + offset).slice(0, 10);
    case "hour": {
      const local = turn.at + offset;
      return iso(local - (local % HOUR) - offset);
    }
    case "session":
      return turn.session;
    case "model":
      return turn.model;
    default:
      return turn.project;
  }
}

/** agents.usage over `turns`, as the core answers it. */
export function usageOf(
  turns: Turn[],
  accounts: LocalAgentAccount[],
  ask: LocalUsageAsk,
): AgentsUsageResult {
  const from = Date.parse(ask.from);
  const to = Date.parse(ask.to);
  const zone = /([+-])(\d{2}):(\d{2})$/.exec(ask.from);
  const offset = zone
    ? (zone[1] === "-" ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) * 60_000
    : 0;
  const groups = new Map<string, UsageRow>();
  for (const turn of turns) {
    const account = accounts.find((a) => a.agent === turn.agent);
    if (!account || turn.at < from || turn.at >= to) continue;
    if (ask.agent && ask.agent !== turn.agent) continue;
    if (ask.account && ask.account !== account.id) continue;
    const k = key(turn, ask, offset);
    const id = `${turn.agent}\u0000${k}`;
    const row = groups.get(id) ?? {
      agent: turn.agent,
      account: account.id,
      [ask.groupBy]: k,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      ...(turn.reasoning === undefined ? {} : { reasoning: 0 }),
      turns: 0,
      side: 0,
      firstAt: iso(turn.at),
      lastAt: iso(turn.at),
    };
    row.input += turn.input;
    row.output += turn.output;
    row.cacheRead += turn.cacheRead;
    row.cacheWrite += turn.cacheWrite;
    if (turn.reasoning !== undefined) row.reasoning = (row.reasoning ?? 0) + turn.reasoning;
    row.turns += 1;
    row.side += turn.side ? 1 : 0;
    if (iso(turn.at) < row.firstAt) row.firstAt = iso(turn.at);
    if (iso(turn.at) > row.lastAt) row.lastAt = iso(turn.at);
    groups.set(id, row);
  }
  const rows = [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, row]) => row);
  return { rows, complete: true };
}

/** Each account's windows at `epoch`: Claude Code's from its reporter once `reporting`. */
export function limitsOf(
  epoch: number,
  accounts: LocalAgentAccount[],
  ask: LocalLimitsAsk,
  reporting: boolean,
): AccountLimits[] {
  const window = (id: string, label: string, used: number, minutes: number, ago: number) => ({
    id,
    label,
    usedPercent: used,
    windowMinutes: minutes,
    resetsAt: iso(epoch + (minutes / 2) * 60_000),
    asOf: iso(epoch - ago * 60_000),
    stale: false,
    samples: [10, 20, 30].map((back) => ({
      at: iso(epoch - (ago + back) * 60_000),
      usedPercent: Math.max(0, used - back / 5),
    })),
  });
  return accounts
    .filter((a) => (!ask.agent || a.agent === ask.agent) && (!ask.account || a.id === ask.account))
    .map((a) => {
      const windows =
        a.agent === "codex"
          ? [
              { ...window("primary", "5-hour limit", 46.5, 300, 4), source: "session" as const },
              { ...window("secondary", "Weekly limit", 18, 10_080, 4), source: "session" as const },
            ]
          : reporting
            ? [
                {
                  ...window("five_hour", "5-hour limit", 23.5, 300, 2),
                  source: "reporter" as const,
                },
                {
                  ...window("seven_day", "Weekly limit", 41.2, 10_080, 2),
                  source: "reporter" as const,
                },
              ]
            : [];
      return {
        agent: a.agent,
        account: a.id,
        windows,
        ...(a.plan ? { plan: a.plan } : {}),
        capability: a.capability,
      };
    });
}

const SETTINGS = '{\n  "model": "opus"\n}\n';

/** The reporter's plan for `agent` on the stub, as the core answers it. */
export function reporterPlanOf(agent: LocalAgentId, installed: boolean): AgentsReporterPlanResult {
  if (agent !== "claude") return { supported: false, installed: false };
  const wrapped =
    '{\n  "statusLine": { "type": "command", "command": "sh reporter.sh" },\n  "model": "opus"\n}\n';
  return {
    supported: true,
    installed,
    path: "/Users/you/.claude/settings.json",
    exists: true,
    before: installed ? wrapped : SETTINGS,
    after: installed ? SETTINGS : wrapped,
  };
}
