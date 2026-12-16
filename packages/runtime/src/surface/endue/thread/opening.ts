/**
 * Which conversation an agent's window opens on (ADR 0411, ADR 0774): the one a row of Eris's card
 * asked for (`openEndueAgent` with a conversation), else, until the person chose one, the newest.
 */
import type { ShellCtx } from "../../../shell/context";
import type { EndueState } from "../../../system/endue-ids";
import { agentConversations } from "./side";

export interface Next {
  id: string;
  /** Asked for: the window takes it as the person's choice, then the ask goes (`taken`). */
  asked: boolean;
}

/** What agent `agentId`'s window opens on next, if anything; `showing` is the one it shows. */
export function nextConversation(
  e: Pick<EndueState, "asked" | "conversations">,
  agentId: string,
  chosen: boolean,
  showing: string | undefined,
): Next | undefined {
  const asked = e.asked[agentId];
  if (asked) return { id: asked, asked: true };
  if (chosen || showing) return undefined;
  const { pinned, recent } = agentConversations(e.conversations, agentId);
  const newest = [...pinned, ...recent].sort((a, b) =>
    (b.lastMessageAt ?? b.updatedAt).localeCompare(a.lastMessageAt ?? a.updatedAt),
  )[0];
  return newest ? { id: newest.id, asked: false } : undefined;
}

/** The window opened on what it was asked for: the ask goes. */
export function taken(ctx: Pick<ShellCtx, "store">, agentId: string): void {
  ctx.store.set((s) => {
    const { [agentId]: _, ...rest } = s.endue.asked;
    return { endue: { ...s.endue, asked: rest } };
  });
}
