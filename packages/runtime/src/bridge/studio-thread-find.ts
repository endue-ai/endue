/**
 * Find and pins on the browser stub's threads (ADR 0750; fixtures and the dev page, never shipped),
 * and rewind (ADR 0751), as the core's studio.messages.find, .pin, .pins and .rewind answer: every
 * message whose words hold the query, in reading order, with the words marked; a message pinned
 * (its first time kept) or unpinned; the conversation's pins, the first pinned first; and the
 * conversation rewound from a message, which goes with every one after it; and a / palette of three
 * skill commands (ADR 0752).
 */
import type { StudioMessage } from "@endue-ai/bridge";
import type { StudioThreadBridge } from "./types";

type FindAndPins = Required<
  Pick<StudioThreadBridge, "find" | "pin" | "pins" | "rewind" | "commands">
>;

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
    async commands() {
      return [
        {
          label: "/news digest",
          tool: "news__digest",
          skill: "News",
          description: "Sum up today's news",
          confirms: false,
        },
        { label: "/news brief", tool: "news__brief", skill: "News", confirms: false },
        { label: "/tone", skill: "Tone", description: "Keep the agent's tone", confirms: false },
      ];
    },
    async rewind(conversationId, messageId) {
      const all = inOrder(conversationId);
      const at = all.findIndex((m) => m.id === messageId);
      if (at < 0) throw Object.assign(new Error("message not found"), { code: "not_found" });
      const gone = new Set(all.slice(at).map((m) => m.id));
      messages[conversationId] = (messages[conversationId] ?? []).filter((m) => !gone.has(m.id));
      return gone.size;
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
