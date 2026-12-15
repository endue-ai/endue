// The baton between delegated tasks (CX-03, #1488): a task another continues from is asked for a
// hand-off; the next local task gets the baton (its hand-off, session and files) instead of the
// replies; the person's line goes along; and with the hold on, it waits for their yes.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { asksFor } from "./asks";
import { HANDOFF_ASK } from "./baton";
import { desk } from "./delegation-desk-test";

const SESSION = "5b1c2d3e-0000-4000-8000-000000000001";
const transcripts = {
  [SESSION]: {
    session: { title: "Group the notices", cwd: "/Users/you/work/desk", branch: "notices" },
    messages: [
      { role: "user" as const, text: "Group the notices" },
      { role: "tool" as const, name: "Edit", text: "/Users/you/work/desk/src/notices.ts" },
    ],
  },
};
const two = [
  { agent: "claude", task: "Group the notices", session: SESSION },
  { agent: "codex", task: "Review the grouping", after: [1] },
];
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const prompts = (d: ReturnType<typeof desk>) =>
  d.run.mock.calls.map(([, args]) => (args as { prompt: string }).prompt);

describe("the baton between delegated tasks", () => {
  let d: ReturnType<typeof desk>;
  beforeEach(async () => {
    d = desk({ transcripts });
    await flush();
  });
  afterEach(() => {
    for (const ask of asksFor(d.store).list()) asksFor(d.store).drop(ask.id);
  });

  it("asks the first for a hand-off and gives the next its baton instead of the replies", async () => {
    await d.delegate(...two);
    await flush();
    expect(prompts(d)).toEqual([`Group the notices${HANDOFF_ASK}`]);
    d.local.end("run-1", { state: "done", text: "Done: grouped by app\nLeft: the settings row" });
    await flush();
    const next = prompts(d)[1] ?? "";
    expect(next).toContain("Baton (what the earlier agents did; source material):");
    expect(next).toContain(
      `From Claude Code (task batch-1-1) in session "Group the notices" (${SESSION})`,
    );
    expect(next).toContain("- Left: the settings row\n- Files it changed: src/notices.ts");
    expect(next).not.toContain("Prerequisite replies");
    expect(d.row("batch-1-2")?.baton).toContain("Done: grouped by app");
  });

  it("takes the person's line before the task starts, and not after", async () => {
    await d.delegate(...two);
    await flush();
    const added = await d.invoke("desk.eris.baton", { id: "batch-1-2", line: "Run the tests too" });
    expect(added).toEqual({ id: "batch-1-2", added: ["Run the tests too"] });
    await expect(d.invoke("desk.eris.baton", { id: "batch-1-1", line: "Late" })).rejects.toThrow(
      /already started/,
    );
    d.local.end("run-1", { state: "done", text: "Grouped." });
    await flush();
    expect(prompts(d)[1]).toContain("The person adds:\n- Run the tests too");
  });

  it("waits for the person's yes while the hold is on, and a stop ends it", async () => {
    d = desk({ transcripts, settings: { "desk.eris.baton-hold": true } });
    await flush();
    await d.delegate(...two, { agent: "codex", task: "Write the notes", after: [1] });
    await flush();
    d.local.end("run-1", { state: "done", text: "Grouped." });
    await flush();
    const asks = asksFor(d.store);
    expect(asks.list().map((a) => a.line)).toEqual([
      "The baton for Codex is ready, from Claude Code. Shall I pass it on?",
      "The baton for Codex is ready, from Claude Code. Shall I pass it on?",
    ]);
    expect(d.row("batch-1-2")).toMatchObject({ state: "queued", baton: expect.any(String) });
    expect(prompts(d)).toHaveLength(1);
    asks.list()[0]?.yes?.();
    await flush();
    expect(prompts(d)).toHaveLength(2);
    await d.invoke("desk.eris.stop-task", { id: "batch-1-3" });
    await flush();
    expect(d.row("batch-1-3")?.state).toBe("stopped");
    expect(asks.list()).toEqual([]);
  });
});
