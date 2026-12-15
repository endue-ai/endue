// What an agent's tool step does (JN-02): one reader for a run's steps and a session's transcript,
// and the one line a thread to the agent carries.
import { describe, expect, it } from "vitest";
import { emptyState } from "../shell/state";
import {
  endedGist,
  GIST_MAX,
  handedGist,
  rowGist,
  stepGist,
  stepOf,
  writtenFiles,
} from "./agent-steps";
import type { Helper } from "./delegation-tasks";

const PATCH = "*** Begin Patch\n*** Update File: src/notify-group.ts\n@@\n*** Add File: src/b.ts\n";

describe("what a tool step does", () => {
  it("maps each named tool to its kind and target, and an unknown tool to a run", () => {
    expect(stepOf("Edit", "/work/desk/src/notify-group.ts")).toEqual({
      kind: "write",
      target: "/work/desk/src/notify-group.ts",
    });
    for (const tool of ["Write", "MultiEdit", "NotebookEdit"])
      expect(stepOf(tool, "a.ts").kind).toBe("write");
    // Codex's file changes come as Edit with every path; a patch names its files.
    expect(stepOf("Edit", "src/a.ts, src/b.ts")).toEqual({ kind: "write", target: "src/a.ts" });
    expect(stepOf("apply_patch", PATCH)).toEqual({ kind: "write", target: "src/notify-group.ts" });
    for (const tool of ["Read", "Grep", "Glob", "Search"])
      expect(stepOf(tool, "notices").kind).toBe("read");
    expect(stepOf("Bash", "pnpm test\nmore")).toEqual({ kind: "run", target: "pnpm test" });
    expect(stepOf("Run", "cargo test")).toEqual({ kind: "run", target: "cargo test" });
    expect(stepOf("github.create_issue")).toEqual({ kind: "run" });
  });

  it("finds the files a step or a transcript turn wrote, as the baton reads them", () => {
    expect(writtenFiles("Write", "/work/a.ts")).toEqual(["/work/a.ts"]);
    expect(writtenFiles("apply_patch", PATCH)).toEqual(["src/notify-group.ts", "src/b.ts"]);
    expect(writtenFiles("Read", "/work/a.ts")).toEqual([]);
  });

  it("says a step in one line of at most 40 characters, by its file's name", () => {
    expect(stepGist("en", stepOf("Edit", "/work/desk/src/notify-group.ts"))).toBe(
      "Editing notify-group.ts",
    );
    expect(stepGist("ko", stepOf("Bash", "pnpm test"))).toBe("pnpm test 실행 중");
    expect(stepGist("en", stepOf("github.create_issue"))).toBe("Working");
    const long = stepGist("en", stepOf("Bash", "pnpm vitest run packages/runtime/src/eris"));
    expect([...long]).toHaveLength(GIST_MAX);
    expect(long.endsWith("…")).toBe(true);
  });

  it("says what an ended task did: its Done line, else its answer's first line", () => {
    expect(endedGist("Grouped them.\n\nDone: grouped the notices by app\nLeft: tests")).toBe(
      "grouped the notices by app",
    );
    expect(endedGist("\nTwo tests fail.\nSee below.")).toBe("Two tests fail.");
    expect(endedGist("")).toBeUndefined();
  });
});

describe("what a handed task does now", () => {
  const row = (id: string, more: Partial<Helper>): Helper => ({
    id,
    batch: "b1",
    source: "local",
    agent: "claude",
    name: "Claude Code",
    task: "Group the notices",
    state: "running",
    text: "",
    ...more,
  });

  it("reads a running task's last step, an ended task's end, and the newest that says one", () => {
    const s = {
      ...emptyState("en"),
      localSteps: { "run-2": { tool: "Edit", detail: "src/notify-group.ts" } },
    };
    const first = row("b1-1", { state: "done", text: "Done: planned it" });
    const next = row("b1-2", { runId: "run-2" });
    expect(rowGist(s, next)).toBe("Editing notify-group.ts");
    expect(rowGist(s, row("b1-3", { runId: "run-3" })), "no step yet").toBeUndefined();
    expect(rowGist(s, first)).toBe("planned it");
    expect(rowGist(s, row("b1-4", { state: "failed", text: "Done: x" }))).toBeUndefined();
    const helpers = [row("b1-3", { runId: "run-3" }), next, first];
    expect(handedGist({ ...s, helpers }, ["b1-1", "b1-2"])).toBe("Editing notify-group.ts");
    expect(handedGist({ ...s, helpers }, ["b1-1", "b1-3"])).toBe("planned it");
  });
});
