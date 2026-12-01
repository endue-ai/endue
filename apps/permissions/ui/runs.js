// The fleet board's actions on agents' runs (ADR 0100): approve or deny the approval a run waits for,
// and stop a run. This app holds perm:manage, so it answers with perm.approve and agent.cancel.
// It talks to the bridge only; main.js hands it the SDK's commands.

const MANAGE = { permission: "perm:manage" };
/** The source of the runs the core records itself. */
const CORE_RUNS = "desk.agents";

/**
 * @typedef {import("@endue-ai/app-sdk").AppCommands} AppCommands
 * @typedef {import("@endue-ai/app-sdk").AppBridge} AppBridge
 * @typedef {Record<string, unknown> | undefined} Args
 */

/** The approval id a run's args carry, or an error a person can read. */
function approvalOf(/** @type {Args} */ args) {
  const id = args?.approval;
  if (typeof id !== "string" || id === "")
    throw new Error("Nothing on this run waits for approval.");
  return id;
}

/**
 * Refuse an agent or an MCP server: these commands carry the person's answer, so the caller that
 * waits for one never gives it (ADR 0078). The core refuses them to agents as well; this keeps a
 * app's own route the same.
 * @param {{ caller?: string, onBehalfOf?: string } | undefined} from
 */
function personOnly(from) {
  for (const caller of [from?.caller ?? "", from?.onBehalfOf ?? ""])
    if (caller.startsWith("agent:") || caller.startsWith("mcp:"))
      throw new Error(`Only the person answers this; ${caller} may not.`);
}

/**
 * Answer `endue.permissions.approve`, `.deny` and `.cancel-run`.
 * @param {{ commands: Pick<AppCommands, "on">, bridge: Pick<AppBridge, "call"> }} ctx
 */
export function wireRuns({ commands, bridge }) {
  commands.on("endue.permissions.approve", async (/** @type {Args} */ args, from) => {
    personOnly(from);
    const answer = args?.answer === "task" ? "task" : "once";
    await bridge.call("perm.approve", { approvalId: approvalOf(args), answer, scope: MANAGE });
    return { approved: true };
  });
  commands.on("endue.permissions.deny", async (/** @type {Args} */ args, from) => {
    personOnly(from);
    await bridge.call("perm.approve", {
      approvalId: approvalOf(args),
      answer: "deny",
      scope: MANAGE,
    });
    return { denied: true };
  });
  commands.on("endue.permissions.cancel-run", async (/** @type {Args} */ args, from) => {
    personOnly(from);
    const run = args?.run;
    if (typeof run !== "string" || run === "") throw new Error("Which run? Give its id as run.");
    const source = /** @type {{ connector?: unknown, instance?: unknown } | undefined} */ (
      args?.source
    );
    const other =
      typeof source?.connector === "string" && source.connector !== CORE_RUNS
        ? {
            source: { connector: source.connector, instance: String(source.instance ?? "default") },
          }
        : {};
    return bridge.call("agent.cancel", { runId: run, scope: MANAGE, ...other });
  });
}
