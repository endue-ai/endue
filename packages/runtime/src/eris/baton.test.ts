// The baton between agents (CX-03, ADR 0762): the hand-off lines of an answer, else its end; the
// files a run's tools changed; the Claude Code memory notes it used; and the text the next reads.
import type { LocalAgentMessage } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { LocalAgentsBridge } from "../bridge/types";
import { batonOf, batonText, changedFiles, handoffOf, lastRun, memoryNotes } from "./baton";
import type { Helper } from "./delegation-tasks";

const tool = (name: string, text: string): LocalAgentMessage => ({ role: "tool", name, text });
const NOTE = "/Users/you/.claude/projects/-Users-you-work-desk/memory/notices.md";

describe("the hand-off", () => {
  it("reads Done, Decided and Left from the end of an answer, in any dress", () => {
    const answer = [
      "I grouped the notices by app.",
      "",
      "**Done:** grouping by app, with tests",
      "- Decided: keep the newest first, as the panel does",
      "Left: the settings row",
    ].join("\n");
    expect(handoffOf(answer)).toEqual([
      "Done: grouping by app, with tests",
      "Decided: keep the newest first, as the panel does",
      "Left: the settings row",
    ]);
  });

  it("takes the end of an answer without one, from a line's start", () => {
    expect(handoffOf("Short answer.")).toEqual(["Short answer."]);
    const long = `${"x".repeat(700)}\nThe last part says what is left.`;
    expect(handoffOf(long)).toEqual(["…The last part says what is left."]);
    expect(handoffOf("  ")).toEqual([]);
  });
});

describe("what a run changed and read", () => {
  const turns: LocalAgentMessage[] = [
    { role: "user", text: "Earlier prompt" },
    tool("Edit", "/Users/you/work/desk/old.ts"),
    { role: "user", text: "Group the notices" },
    tool("Read", NOTE),
    tool("Edit", "/Users/you/work/desk/src/notices.ts"),
    tool("Write", "/Users/you/work/desk/src/notices.test.ts"),
    tool("Edit", "/Users/you/work/desk/src/notices.ts"),
    tool("Bash", "pnpm test"),
    tool("apply_patch", "*** Begin Patch\n*** Update File: src/a.ts\n*** Add File: src/b.ts\n"),
    { role: "assistant", text: "Done." },
  ];

  it("reads only the session's last run, after its last prompt", () => {
    expect(lastRun(turns)[0]).toEqual(tool("Read", NOTE));
  });

  it("lists the files its tools changed once, Claude Code's edits and Codex's patches", () => {
    expect(changedFiles(lastRun(turns))).toEqual([
      "/Users/you/work/desk/src/notices.ts",
      "/Users/you/work/desk/src/notices.test.ts",
      "src/a.ts",
      "src/b.ts",
    ]);
  });

  it("names the Claude Code memory notes it read or wrote", () => {
    expect(memoryNotes(turns)).toEqual([NOTE]);
    expect(memoryNotes([tool("Read", "/Users/you/work/desk/memory/x.md")])).toEqual([]);
  });
});

describe("a baton", () => {
  const row = (extra: Partial<Helper> = {}): Helper => ({
    id: "batch-1-1",
    batch: "batch-1",
    source: "local",
    agent: "claude",
    name: "Claude Code",
    task: "Group the notices",
    state: "done",
    text: "Done: grouped\nLeft: the settings row",
    ...extra,
  });

  it("adds the session, its folder and branch, and files said from the folder", async () => {
    const transcript = vi.fn(async () => ({
      session: { title: "Group the notices", cwd: "/Users/you/work/desk", branch: "notices" },
      messages: [
        { role: "user", text: "Group the notices" },
        tool("Edit", "/Users/you/work/desk/src/notices.ts"),
        tool("Read", NOTE),
      ],
      truncated: false,
    }));
    const local = { transcript } as unknown as LocalAgentsBridge;
    const baton = await batonOf(row({ sessionId: "s-1" }), local);
    expect(transcript).toHaveBeenCalledWith("claude", "s-1", 200);
    expect(baton).toMatchObject({
      session: { id: "s-1", title: "Group the notices", folder: "/Users/you/work/desk" },
      changed: ["src/notices.ts"],
      notes: [NOTE],
    });
    expect(batonText([baton], ["Run the tests too"])).toBe(
      [
        'From Claude Code (task batch-1-1) in session "Group the notices" (s-1), folder /Users/you/work/desk, branch notices:',
        "- Done: grouped",
        "- Left: the settings row",
        "- Files it changed: src/notices.ts",
        `- Memory notes it used: ${NOTE}`,
        "",
        "The person adds:",
        "- Run the tests too",
      ].join("\n"),
    );
  });

  it("is the hand-off alone for an endue AI agent's task or a run with no session", async () => {
    const transcript = vi.fn();
    const local = { transcript } as unknown as LocalAgentsBridge;
    expect(await batonOf(row({ source: "endue", sessionId: "s-1" }), local)).toEqual({
      from: "batch-1-1",
      name: "Claude Code",
      handoff: ["Done: grouped", "Left: the settings row"],
      changed: [],
      notes: [],
    });
    await batonOf(row(), local);
    expect(transcript).not.toHaveBeenCalled();
  });
});
