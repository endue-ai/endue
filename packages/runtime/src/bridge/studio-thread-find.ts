/**
 * Find and pins on the browser stub's threads (ADR 0750; fixtures and the dev page, never shipped),
 * as the core's studio.messages.find, .pin and .pins answer: every message whose words hold the
 * query, in reading order, with the words marked; a message pinned (its first time kept) or
 * unpinned; and the conversation's pins, the first pinned first.
 */
import type { StudioMessage } from "@endue-ai/bridge";
import type { StudioThreadBridge } from "./types";

type FindAndPins = Required<Pick<StudioThreadBridge, "find" | "pin" | "pins">>;

export function findAndPins(
  messages: Record<string, StudioMessage[]>,
  now: () => string,
): FindAndPins {
  const inOrder = (conversationId: string) =>
    [...(messages[conversationId] ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return {
    async find(conversationId, query) {
      const words = query.trim().toLowerCase();
      if ([...words].length < 2) throw new Error("Type at least 2 characters");
      const matches = inOrder(conversationId).flatMap((m) => {
        const at = m.text.toLowerCase().indexOf(words);
        if (at < 0) return [];
        const start = [...m.text.slice(0, at)].length;
        return [
          { messageId: m.id, snippet: m.text, spans: [{ start, end: start + [...words].length }] },
        ];
      });
      return { matches, truncated: false };
    },
    async pin(conversationId, messageId, pinned) {
      const found = messages[conversationId]?.find((m) => m.id === messageId);
      if (!found) throw new Error("Message not found");
      if (!pinned) delete found.pinnedAt;
      else found.pinnedAt ??= now();
      return found.pinnedAt;
    },
    async pins(conversationId) {
      return inOrder(conversationId)
        .filter((m): m is StudioMessage & { pinnedAt: string } => Boolean(m.pinnedAt))
        .sort((a, b) => a.pinnedAt.localeCompare(b.pinnedAt))
        .map((m) => ({
          messageId: m.id,
          role: m.role,
          text: m.text.slice(0, 600),
          createdAt: m.createdAt,
          pinnedAt: m.pinnedAt,
          removed: false,
        }));
    },
  };
}
