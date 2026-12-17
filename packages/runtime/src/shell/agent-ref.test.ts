// What an agent at work looks at (ADR 0460): the window its work shows in and, for an agent
// program, the Git and terminal windows on its run's folder (JN-06).
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { SurfacePlacement } from "../modes/types";
import { agentLooksAt, agentOfView, agentPresence } from "./agent-ref";
import { type DeskState, emptyState } from "./state";
import type { WindowFolder } from "./window-folders";

const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 1, h: 1 }) as SurfacePlacement;
const run = (cwd: string, state: LocalAgentRun["state"] = "running") =>
  ({ runId: "r1", agent: "claude", state, cwd }) as LocalAgentRun;
const FOLDERS: WindowFolder[] = [
  { window: "endue.git", kind: "repo", folder: "/work/desk" },
  { window: "endue.git-studio", kind: "repo", folder: "/work/other" },
  { window: "endue.terminal", kind: "shell", folder: "/work/elsewhere" },
];

/** Claude Code's screen, Git on its repository, Git Studio on another, and a terminal, in front. */
function desk(runs: LocalAgentRun[], folders = FOLDERS): DeskState {
  const s = emptyState("en");
  return {
    ...s,
    localAgents: [{ id: "claude", name: "Claude Code" } as LocalAgent],
    localRuns: runs,
    windowFolders: folders,
    wm: {
      ...s.wm,
      windows: {
        [s.wm.here]: ["local:claude", "endue.git", "endue.git-studio", "endue.terminal"].map(win),
        other: [win("notes")],
      },
    },
  };
}

const claude = agentOfView("local:claude");

describe("what an agent at work looks at", () => {
  it("a running run in a repository looks at the Git window on it and a terminal inside it", () => {
    if (!claude) throw new Error("no agent");
    const inside = {
      window: "endue.terminal",
      kind: "shell",
      folder: "/work/desk/packages",
    } as const;
    const s = desk([run("/work/desk/packages/runtime")], [...FOLDERS, inside]);
    expect(agentLooksAt(s, claude)).toEqual(["local:claude", "endue.git", "endue.terminal"]);
    // Not at Git Studio on another repository, nor a terminal elsewhere.
    expect(agentLooksAt(desk([run("/work/desk/packages/runtime")]), claude)).toEqual([
      "local:claude",
      "endue.git",
    ]);
  });

  it("with no Git window on its repository, a terminal inside its folder still counts", () => {
    if (!claude) throw new Error("no agent");
    const folders: WindowFolder[] = [
      { window: "endue.terminal", kind: "shell", folder: "/work/x/" },
    ];
    expect(agentLooksAt(desk([run("/work/x")], folders), claude)).toEqual([
      "local:claude",
      "endue.terminal",
    ]);
  });

  it("looks at nothing once its run ended", () => {
    if (!claude) throw new Error("no agent");
    expect(agentLooksAt(desk([run("/work/desk", "done")]), claude)).toEqual([]);
  });
});

describe("how an agent stands", () => {
  it("an endue agent asking about a line the talk line sent it waits for the person (ADR 0797)", () => {
    const ref = { kind: "endue" as const, id: "a_mira", view: "endue-agent:a_mira" };
    const s = emptyState("en");
    expect(agentPresence(s, ref)).toBe("idle");
    const asks = { view: ref.view, line: "book lunch", state: "asks" as const, at: 0 };
    expect(agentPresence({ ...s, agentSends: [asks] }, ref)).toBe("waiting");
    expect(agentPresence({ ...s, agentSends: [{ ...asks, state: "done" }] }, ref)).toBe("idle");
  });
});
