// @vitest-environment jsdom
// The windows an agent at work uses glow softly in the agents' colour (ADR 0775): its own screen and
// the Git and terminal windows on its run's folder, while it works, apart from the windows Eris is at.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { ManualClock } from "../clock";
import type { SurfacePlacement } from "../modes/types";
import { AGENT_GLOW, agentWindowsOf, mountAgentGlow } from "./agent-glow";
import type { ShellCtx } from "./context";
import { type DeskState, emptyState, Store } from "./state";
import { Ticker } from "./ticker";
import type { WindowFolder } from "./window-folders";

const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 1, h: 1 }) as SurfacePlacement;
const run = (state: LocalAgentRun["state"] = "running") =>
  ({ runId: "r1", agent: "claude", state, cwd: "/work/desk" }) as LocalAgentRun;
const FOLDERS: WindowFolder[] = [
  { window: "endue.git", kind: "repo", folder: "/work/desk" },
  { window: "endue.terminal", kind: "shell", folder: "/elsewhere" },
];

/** Claude Code's screen, Git on its repository and a terminal elsewhere, in front. */
function desk(runs: LocalAgentRun[]): DeskState {
  const s = emptyState("en");
  return {
    ...s,
    localAgents: [{ id: "claude", name: "Claude Code" } as LocalAgent],
    localRuns: runs,
    windowFolders: FOLDERS,
    wm: {
      ...s.wm,
      windows: { [s.wm.here]: ["local:claude", "endue.git", "endue.terminal"].map(win) },
    },
  };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
});

describe("the windows an agent at work uses", () => {
  it("are its screen and the Git window on its folder while it runs, and none once it stopped", () => {
    expect(agentWindowsOf(desk([run()]))).toEqual(["endue.git", "local:claude"]);
    expect(agentWindowsOf(desk([run("done")]))).toEqual([]);
  });

  it("glow softly as the agent starts, in their own account, and go dark as it stops", async () => {
    const store = new Store(desk([]));
    const ticker = new Ticker(new ManualClock());
    const ctx = { store, ticker, reduced: () => true } as unknown as ShellCtx;
    const stop = mountAgentGlow(ctx);
    cleanups.push(stop, () => ticker.dispose());
    expect(store.get().agentWindows).toEqual([]);
    store.set({ localRuns: [run()] });
    expect(store.get().agentWindows).toEqual([
      { id: "endue.git", glow: AGENT_GLOW },
      { id: "local:claude", glow: AGENT_GLOW },
    ]);
    expect(store.get().erisWindows, "none of them hers").toEqual([]);
    store.set({ localRuns: [run("done")] });
    await new Promise((r) => setTimeout(r, 0));
    expect(store.get().agentWindows).toEqual([]);
  });
});
