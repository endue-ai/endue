// The run a Fleet command acts on: the one its args name, else the card in focus on the board.

/**
 * @typedef {import("@endue-ai/bridge").UniversalEntry} Entry
 * @typedef {{ entries(): Entry[], focused(): Entry | null }} Board
 */

/** The source of the sessions the person started themselves (#869): the desk cannot stop them. */
export const OBSERVED = "desk.agents.observed";
/** The source of the runs the desk's local agents run (#868). */
export const LOCAL = "desk.agents.local";

/**
 * @param {Board} board
 * @param {Record<string, unknown> | undefined} args
 * @returns {Entry}
 */
export function runOf(board, args) {
  const id = args?.run;
  const run =
    typeof id === "string" ? board.entries().find((entry) => entry.id === id) : board.focused();
  if (!run)
    throw new Error(typeof id === "string" ? `${id} is not on the board` : "No run is in focus");
  return run;
}

/** The connector a run's source names. @param {Entry} run */
export const sourceOf = (run) =>
  /** @type {{ connector?: string, instance?: string } | undefined} */ (run.source)?.connector ??
  "";

/**
 * Refuse an agent or an MCP server: these commands carry the person's choice (ADR 0078).
 * @param {{ caller?: string, onBehalfOf?: string } | undefined} from
 */
export function personOnly(from) {
  for (const caller of [from?.caller ?? "", from?.onBehalfOf ?? ""])
    if (caller.startsWith("agent:") || caller.startsWith("mcp:"))
      throw new Error(`Only the person does this; ${caller} may not.`);
}
