/**
 * Which coding agent builds an app Eris hands over (ADR 0952), one rule for her tool and for the
 * question that asks the person first: one installed with its own folder, which signing in to it
 * makes (ADR 0884), the one she names or else Codex before Claude Code (ADR 0405). Pure.
 */
import type { LocalAgent, LocalAgentId } from "@endue-ai/bridge";
import { MAKE } from "./specs";

export const AGENT_NAMES: Record<LocalAgentId, string> = { codex: "Codex", claude: "Claude Code" };
const ORDER: LocalAgentId[] = ["codex", "claude"];

export const isAgentId = (value: unknown): value is LocalAgentId =>
  value === "codex" || value === "claude";

/** The agents that can build here, in the order the desk prefers them. */
export function readyAgents(agents: readonly LocalAgent[]): LocalAgentId[] {
  return ORDER.filter((id) => agents.some((a) => a.id === id && a.program && a.home));
}

/** The agent a build uses: `given` when it is ready, else the first ready one; none when none is. */
export function agentFor(given: unknown, agents: readonly LocalAgent[]): LocalAgentId | undefined {
  const ready = readyAgents(agents);
  if (isAgentId(given)) return ready.includes(given) ? given : undefined;
  return ready[0];
}

/** What she says when no build starts: plainly, with a smaller app of her own offered. */
export const OFFER = `Tell the person so plainly, and offer to make a smaller version yourself with ${MAKE}.`;

/** Why no build starts, for her to say: which agent is not ready, and which is. */
export function notReady(given: LocalAgentId | undefined, agents: readonly LocalAgent[]): string {
  const ready = readyAgents(agents)[0];
  if (given && ready)
    return `${AGENT_NAMES[given]} is not installed and signed in on this computer; ${AGENT_NAMES[ready]} is. Ask the person which to use, or offer to make a smaller version yourself with ${MAKE}.`;
  const who = given ? `${AGENT_NAMES[given]} is not` : "Neither Codex nor Claude Code is";
  return `${who} installed and signed in on this computer, so no build starts. ${OFFER}`;
}
