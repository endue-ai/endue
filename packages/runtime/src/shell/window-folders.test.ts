// The folders the Git, Git Studio and terminal windows show (JN-06): read from their apps only
// while an agent program's run works and such a window is in front, and again when a run starts.
import type { LocalAgentRun } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { SurfacePlacement } from "../modes/types";
import type { ShellCtx } from "./context";
import { type DeskState, emptyState, Store } from "./state";
import { mountWindowFolders, runFolders, windowsOnFolder, within } from "./window-folders";

const win = (id: string) => ({ id, app: id, x: 0, y: 0, w: 1, h: 1 }) as SurfacePlacement;
const runIn = (runId: string, cwd: string, state: LocalAgentRun["state"] = "running") =>
  ({ runId, agent: "codex", state, cwd }) as LocalAgentRun;
const flush = () => new Promise((done) => setTimeout(done, 0));

function desk(windows: string[], runs: LocalAgentRun[] = []) {
  const s = emptyState("en");
  return new Store({
    ...s,
    localRuns: runs,
    wm: { ...s.wm, windows: { [s.wm.here]: windows.map(win) } },
  } as DeskState);
}

/** The apps' answers, as `endue.git.state` and `endue.terminal.sessions` give them. */
function apps() {
  const answers: Record<string, unknown> = {
    "endue.git.state": { root: "/work/desk", branch: "main" },
    "endue.terminal.sessions": [{ session: "1", cwd: "/work/desk/apps" }, { session: "2" }],
  };
  const run = vi.fn(async (id: string) => answers[id]);
  const commands = { has: (id: string) => id in answers, run };
  return { run, runtime: { commands } as unknown as ShellCtx["runtime"] };
}

describe("a window's folder", () => {
  it("a path is within a folder when it is it or lies inside it", () => {
    expect(within("/work/desk/", "/work/desk")).toBe(true);
    expect(within("/work/desk/apps", "/work/desk/")).toBe(true);
    expect(within("/work/desktop", "/work/desk")).toBe(false);
    expect(within("C:\\work\\desk\\apps", "C:\\work\\desk")).toBe(true);
  });

  it("is read only while a run works and such a window is in front, and again as a run starts", async () => {
    const { run, runtime } = apps();
    const store = desk(["endue.git", "endue.terminal", "notes"]);
    const off = mountWindowFolders({ store, runtime });
    await flush();
    expect(run).not.toHaveBeenCalled();
    store.set({ localRuns: [runIn("r1", "/work/desk/apps/git")] });
    await flush();
    expect(run.mock.calls.map(([id]) => id).sort()).toEqual([
      "endue.git.state",
      "endue.terminal.sessions",
    ]);
    expect(store.get().windowFolders).toEqual([
      { window: "endue.git", kind: "repo", folder: "/work/desk" },
      { window: "endue.terminal", kind: "shell", folder: "/work/desk/apps" },
    ]);
    const s = store.get();
    expect(windowsOnFolder(s, runFolders(s, "codex"))).toEqual(["endue.git", "endue.terminal"]);
    // Another change of the desk reads nothing again; a run that starts does.
    store.set({ lang: "ko" });
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
    store.set({ localRuns: [runIn("r2", "/work/desk"), ...store.get().localRuns] });
    await flush();
    expect(run).toHaveBeenCalledTimes(4);
    // Once no run works, nothing is kept.
    store.set({ localRuns: store.get().localRuns.map((r) => ({ ...r, state: "done" as const })) });
    await flush();
    expect(store.get().windowFolders).toEqual([]);
    off();
  });

  it("a window on another desktop or of another app is never read", async () => {
    const { run, runtime } = apps();
    const store = desk(["notes"], [runIn("r1", "/work/desk")]);
    const off = mountWindowFolders({ store, runtime });
    await flush();
    expect(run).not.toHaveBeenCalled();
    expect(windowsOnFolder(store.get(), ["/work/desk"])).toEqual([]);
    off();
  });
});
