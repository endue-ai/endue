/** How the session a delegated task continues looked as the task started (CX-04, ADR 0763): its
 * title and when it was last active, read from the program's own files once, before the run makes
 * it active again, so the task panel can say "continues yesterday 22:40's session". */
import type { LocalAgentsBridge } from "../bridge/types";
import type { Helper } from "./delegation-tasks";

const IN_CORE = new Set(["claude", "codex"]);
const TITLE_MAX = 200;

/** The continued session's title and last activity, or nothing when it cannot be read. */
export async function sessionSeen(
  row: Helper,
  local?: LocalAgentsBridge,
): Promise<Pick<Helper, "sessionTitle" | "sessionAt">> {
  if (!row.session || !local || !IN_CORE.has(row.agent)) return {};
  const agent = row.agent as "claude" | "codex";
  const read = await local.transcript(agent, row.session, 1).catch(() => undefined);
  if (!read) return {};
  const { title, updatedAt, startedAt } = read.session;
  const at = updatedAt ?? startedAt;
  return {
    ...(title?.trim() ? { sessionTitle: [...title.trim()].slice(0, TITLE_MAX).join("") } : {}),
    ...(at ? { sessionAt: at } : {}),
  };
}
