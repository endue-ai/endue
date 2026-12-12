/**
 * An endue AI task that needs the person's input, asked in words (ADR 0621): she says what the
 * agent asks, and the person's next line goes into the agent's conversation as theirs
 * (`studio.chat.send`, which only the desk may call). The task runs again, and how that run ends
 * (`studio.chat.event`) becomes the task's end; one that needs input again is asked again. The
 * conversation comes from the task's conversation link, which the desk keeps across a restart.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import type { Asks } from "./asks";
import { erisText } from "./copy";
import { type Helper, updateHelper } from "./delegation";

const STUDIO = { permission: "studio:manage" } as const;

/** The conversation an agent's conversation page names, or undefined (a space's has none). */
export function conversationOf(url: string | undefined): string | undefined {
  const id = /\/conversations\/([^/?#]+)$/u.exec(url ?? "")?.[1];
  return id ? decodeURIComponent(id) : undefined;
}

type Ctx = Pick<ShellCtx, "store">;

export function watchInput(
  ctx: Ctx,
  core: Pick<BridgeClient, "onEvent" | "call">,
  asks: Asks,
): () => void {
  const { store } = ctx;
  /** The task each conversation's next run answers for, once the person's line went in. */
  const following = new Map<string, string>();
  let sent = 0;
  const send = async (row: Helper, conversation: string, line: string) => {
    const messageId = `ask-${row.id}-${Date.now().toString(36)}-${++sent}`.slice(0, 64);
    following.set(conversation, row.id);
    updateHelper(store, row.id, { state: "running", text: "" });
    try {
      const params = { agentId: row.agent, conversationId: conversation, text: line, messageId };
      await core.call("studio.chat.send", { ...params, scope: STUDIO });
    } catch (error) {
      following.delete(conversation);
      updateHelper(store, row.id, { state: "needs_input", text: row.text });
      throw error;
    }
  };
  const ask = (row: Helper) => {
    const conversation = conversationOf(row.conversationUrl);
    const id = `input:${row.id}`;
    if (row.source !== "endue" || row.state !== "needs_input" || !conversation) return;
    const lang = store.get().lang;
    asks.add({
      id,
      kind: "input",
      line: erisText(lang, "ask.input", { name: row.name, message: row.text || row.task }),
      tier: 2,
      reply: (line) => send(row, conversation, line),
    });
  };
  const rows = (helpers: Helper[]) => {
    for (const row of helpers) {
      if (row.state === "needs_input") ask(row);
      else asks.drop(`input:${row.id}`);
    }
  };
  rows(store.get().helpers);
  const offs = [
    store.watch((s) => s.helpers, rows),
    core.onEvent((event) => {
      if (event.event !== "studio.chat.event") return;
      const { conversationId, kind, text, message } = event.data;
      const id = following.get(conversationId);
      if (!id) return;
      const end: Partial<Helper> | undefined =
        kind === "completed"
          ? { state: "done", text: text ?? "" }
          : kind === "needsInput"
            ? { state: "needs_input", text: message ?? "" }
            : kind === "failed"
              ? { state: "failed", text: message ?? "" }
              : kind === "cancelled"
                ? { state: "stopped", text: "" }
                : undefined;
      if (!end) return;
      following.delete(conversationId);
      updateHelper(store, id, end);
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
