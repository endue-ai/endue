/**
 * The local agents' accounts, counted usage and limit windows as read-only tools (issues 863, 864):
 * Eris and agents ask how many tokens each account used, by day, hour, session, model or project,
 * which accounts are on this computer, and how far into each limit window they are. They answer
 * what the core answers (agents.accounts, agents.usage, agents.limits), unchanged. The reporter's
 * plan is a tool too; installing and removing it are the person's commands, not agents' tools.
 */
import type { LocalAgentId, UsageGroupBy } from "@endue-ai/bridge";
import type { LocalLimitsAsk, LocalUsageAsk } from "../bridge/types";
import { CommandError } from "../commands";
import type { Fields } from "./local-agent-schemas";
import { isLocalAgent } from "./local-ids";

const GROUPS: readonly UsageGroupBy[] = ["day", "hour", "session", "model", "project"];
const QUARTER_MS = 15 * 60 * 1000;
const ACCOUNT = /^[0-9a-f]{16}$/;

const TIME = {
  type: "string",
  format: "date-time",
  description: "An RFC 3339 time on a quarter hour, such as 2026-11-03T00:00:00+09:00.",
};

export const usageSchemas = {
  accounts: {
    description:
      "List the accounts of the agent programs on this computer (Claude Code, Codex): one per " +
      "program and home folder, with its id, its label (the address the program records, or the " +
      "person's own name for it), its organisation and plan when recorded, and what the program " +
      "records on this computer (tokens, limits, account).",
    args: { type: "object", properties: {}, additionalProperties: false } as Fields,
    readOnly: true,
  },
  usage: {
    description:
      "How many tokens the local agent sessions used between from and to, counted from the " +
      "programs' own session files: rows per account, then by day, hour, session, model or " +
      "project (groupBy), each with input, output, cacheRead, cacheWrite, reasoning (Codex), " +
      "turns, side (sub-agents' turns), firstAt and lastAt. Days and hours are cut at from's " +
      "UTC offset. complete is false while the first count goes on.",
    args: {
      type: "object",
      properties: {
        from: TIME,
        to: { ...TIME, description: "The end, after from, on a quarter hour (exclusive)." },
        groupBy: { type: "string", enum: GROUPS },
        agent: { type: "string", enum: ["claude", "codex"] },
        account: { type: "string", pattern: ACCOUNT.source },
      },
      required: ["from", "to", "groupBy"],
      additionalProperties: false,
    } as Fields,
    readOnly: true,
  },
  limits: {
    description:
      "Each local agent account's limit windows as its program last stated them, never guessed: " +
      "usedPercent (0 to 100), windowMinutes and resetsAt when stated, asOf (when stated), " +
      "source (session: Codex's session files; reporter: Claude Code's status line, once the " +
      "person installed the desk's reporter), stale with staleReason (aged: older than 15 " +
      "minutes while the account worked since; reset: its reset time passed, so it is not 0 " +
      "percent but unknown until the program reports again) and samples of the last hour. An " +
      "account with no windows has not stated any; its capability says whether it can.",
    args: {
      type: "object",
      properties: {
        agent: { type: "string", enum: ["claude", "codex"] },
        account: { type: "string", pattern: ACCOUNT.source },
      },
      additionalProperties: false,
    } as Fields,
    readOnly: true,
  },
  reporter: {
    description:
      "Whether the desk's limits reporter can be installed for an account (Claude Code only; " +
      "Codex writes its limits in its session files), whether it is, and the program's settings " +
      "file before and after installing (or, once installed, removing) it. Writes nothing; " +
      "installing is the person's own choice in the Usage app.",
    args: {
      type: "object",
      properties: {
        agent: { type: "string", enum: ["claude", "codex"] },
        account: { type: "string", pattern: ACCOUNT.source },
      },
      required: ["agent", "account"],
      additionalProperties: false,
    } as Fields,
    readOnly: true,
  },
};

const fail = (why: string): never => {
  throw new CommandError("failed", why);
};

/** A time the core takes: RFC 3339 with an offset, on a quarter hour. */
function time(name: string, value: unknown): string {
  const ok =
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(value);
  if (!ok) return fail(`${name} must be an RFC 3339 time, such as 2026-11-03T00:00:00Z`);
  if (Date.parse(value) % QUARTER_MS !== 0) return fail(`${name} must fall on a quarter hour`);
  return value;
}

/** The args of desk.agents.usage as agents.usage takes them, or why they are not. */
export function usageArgs(args: unknown): LocalUsageAsk {
  const a = (args ?? {}) as Record<string, unknown>;
  const from = time("from", a.from);
  const to = time("to", a.to);
  if (Date.parse(to) <= Date.parse(from)) fail("to must come after from");
  const groupBy = a.groupBy;
  if (typeof groupBy !== "string" || !GROUPS.includes(groupBy as UsageGroupBy))
    fail(`groupBy must be one of ${GROUPS.join(", ")}`);
  const ask: LocalUsageAsk = { from, to, groupBy: groupBy as UsageGroupBy };
  if (a.agent !== undefined) {
    if (typeof a.agent !== "string" || !isLocalAgent(a.agent)) fail("agent is claude or codex");
    ask.agent = a.agent as LocalUsageAsk["agent"];
  }
  if (a.account !== undefined) {
    if (typeof a.account !== "string" || !ACCOUNT.test(a.account))
      fail("account is an id from desk.agents.accounts");
    ask.account = a.account as string;
  }
  return ask;
}

function agentOf(value: unknown): LocalAgentId {
  if (typeof value !== "string" || !isLocalAgent(value)) return fail("agent is claude or codex");
  return value as LocalAgentId;
}

function accountOf(value: unknown): string {
  if (typeof value !== "string" || !ACCOUNT.test(value))
    return fail("account is an id from desk.agents.accounts");
  return value;
}

/** The args of desk.agents.limits as agents.limits takes them. */
export function limitsArgs(args: unknown): LocalLimitsAsk {
  const a = (args ?? {}) as Record<string, unknown>;
  const ask: LocalLimitsAsk = {};
  if (a.agent !== undefined) ask.agent = agentOf(a.agent);
  if (a.account !== undefined) ask.account = accountOf(a.account);
  return ask;
}

/** The account a reporter command names, and the reviewed text for install. */
export function reporterArgs(args: unknown, install = false) {
  const a = (args ?? {}) as Record<string, unknown>;
  const named = { agent: agentOf(a.agent), account: accountOf(a.account) };
  if (!install) return { ...named, before: "" };
  if (typeof a.before !== "string") fail("before is the settings text from the plan");
  return { ...named, before: a.before as string };
}
