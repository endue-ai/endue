// What the core keeps of Eris's work across restarts (ADR 0507): her delegated tasks through
// brain.delegations.*, and the current conversation's cut turn read from brain.conversations.*.
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";

type KeptWork = NonNullable<ShellBridge["brain"]["kept"]>;

const SCOPE = { permission: "brain:converse" } as const;

export function keptWork(core: BridgeClient): KeptWork {
  return {
    async save(tasks) {
      await core.call("brain.delegations.save", { tasks: [...tasks], scope: SCOPE });
    },
    async list(offset) {
      const page = await core.call("brain.delegations.list", {
        ...(offset ? { offset } : {}),
        scope: SCOPE,
      });
      return { tasks: page.tasks, ...(page.next ? { next: page.next } : {}) };
    },
    async clear() {
      return (await core.call("brain.delegations.clear", { scope: SCOPE })).cleared;
    },
    async cutTurn() {
      const listed = await core.call("brain.conversations.list", { limit: 50, scope: SCOPE });
      const current = listed.conversations.find((c) => c.current);
      if (!current) return null;
      const { lines } = await core.call("brain.conversations.get", {
        conversationId: current.conversationId,
        scope: SCOPE,
      });
      const last = lines.at(-1);
      if (!last?.cut || !last.turnId) return null;
      const turn = lines.filter((line) => line.turnId === last.turnId);
      const asked = turn.find((line) => line.kind === "person")?.text ?? "";
      const done = turn
        .filter((line) => line.kind === "step" && line.ok !== false)
        .map((line) => line.title ?? line.command ?? "")
        .filter(Boolean);
      return { turnId: last.turnId, asked, done };
    },
  };
}
