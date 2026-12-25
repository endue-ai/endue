// An endue AI task that needs input, asked in words (ADR 0621): the person's next line goes into
// the agent's conversation, and how that run ends becomes the task's end.
import { afterEach, describe, expect, it } from "vitest";
import { askDesk, settle } from "./ask-desk-test";
import { conversationOf } from "./ask-input";
import { answerAsk } from "./ask-mount";
import { asksFor } from "./asks";
import type { Helper } from "./delegation";

const URL = "https://endue.ai/agents/mira/conversations/c-9";
const task = (more: Partial<Helper> = {}): Helper => ({
  id: "batch-1-1",
  batch: "batch-1",
  source: "endue",
  agent: "mira",
  name: "Mira",
  task: "Save the report",
  state: "needs_input",
  text: "Which folder?",
  conversationUrl: URL,
  ...more,
});
const row = (d: ReturnType<typeof askDesk>) => d.store.get().helpers[0];
const event = (kind: string, more: Record<string, string> = {}) => ({
  event: "studio.chat.event",
  data: { conversationId: "c-9", runId: "run-2", kind, ...more },
});

let offs: (() => void)[] = [];
afterEach(() => {
  for (const off of offs) off();
  offs = [];
});

describe("a task's input, asked in words", () => {
  it("sends the next line into its conversation and follows the run to its end", async () => {
    const d = askDesk();
    offs.push(d.off);
    d.store.set({ helpers: [task()] });
    expect(d.said.at(-1)).toBe("Mira asks: Which folder? What shall I tell it?");
    await expect(answerAsk(d.ctx, "Documents, please")).resolves.toBe("I passed it on.");
    const [sent] = d.calls("studio.chat.send") as Record<string, unknown>[];
    expect(sent).toMatchObject({
      agentId: "mira",
      conversationId: "c-9",
      text: "Documents, please",
      scope: { permission: "studio:manage" },
    });
    expect(String(sent?.messageId)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(row(d)?.state).toBe("running");

    d.emit(event("needsInput", { message: "Which file name?" }));
    expect(row(d)).toMatchObject({ state: "needs_input", text: "Which file name?" });
    await settle(d);
    expect(d.said.at(-1)).toBe("Mira asks: Which file name? What shall I tell it?");
    expect(asksFor(d.store).list()[0]?.from).toBe("Mira");
    await answerAsk(d.ctx, "report.pdf");
    d.emit(event("completed", { text: "Saved in Documents." }));
    expect(row(d)).toMatchObject({ state: "done", text: "Saved in Documents." });
  });

  it("finds the conversation in the task's link, which survives a restart", () => {
    expect(conversationOf(URL)).toBe("c-9");
    expect(conversationOf("https://endue.ai/agents/mira/conversations/c%2010")).toBe("c 10");
    expect(conversationOf("https://endue.ai/spaces/s-1/admin")).toBeUndefined();
    expect(conversationOf(undefined)).toBeUndefined();
  });
});

it("ignores a stale run and never sends another task's correction as input", async () => {
  const d = askDesk();
  offs.push(d.off);
  d.store.set({ helpers: [task()] });
  expect(answerAsk(d.ctx, "1번 코덱스 작업을 일정 요약으로 바꿔")).toBeUndefined();
  expect(answerAsk(d.ctx, "2번 멈춰")).toBeUndefined();
  expect(d.calls("studio.chat.send")).toHaveLength(0);
  await answerAsk(d.ctx, "Documents");
  d.emit(event("completed", { runId: "older", text: "Old answer" }));
  expect(row(d)?.state).toBe("running");
  d.emit(event("completed", { text: "Current answer" }));
  expect(row(d)?.text).toBe("Current answer");
});
