/**
 * The local agents' accounts and counted usage as read-only tools (#863): Eris and agents ask how
 * many tokens each account used, by day, hour, session, model or project, and which accounts are
 * on this computer. Both answer what the core answers (agents.accounts, agents.usage), unchanged.
 */
import type { UsageGroupBy } from "@endue-ai/bridge";
import type { LocalUsageAsk } from "../bridge/types";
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
