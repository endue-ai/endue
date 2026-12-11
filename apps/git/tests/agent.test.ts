import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { mount, ROOT, repository, z } from "./harness";

const DIRTY = z(
  "# branch.oid 1111111111111111111111111111111111111111",
  "# branch.head main",
  "# branch.upstream origin/main",
  "# branch.ab +1 -2",
  "1 M. N... 100644 100644 100644 1 2 staged.js",
  "1 .M N... 100644 100644 100644 1 2 unstaged.js",
  "? new.txt",
);

const manifest = () =>
  JSON.parse(readFileSync(join(import.meta.dirname, "../app.json"), "utf8")) as AppManifest;

describe("endue.git.state, for agents (ADR 0088)", () => {
  it("answers the repository a path is in as data", async () => {
    const { host, git } = await mount({
      script: repository({ "status --porcelain": { stdout: DIRTY } }),
    });
    const state = await host.command("endue.git.state", { path: "~/Project/Desk/src" });
    expect(git.calls[0]?.args).toEqual(["rev-parse", "--show-toplevel"]);
    expect(state).toEqual({
      root: ROOT,
      name: "Desk",
      branch: "main",
      upstream: "origin/main",
      ahead: 1,
      behind: 2,
      head: "1111111111111111111111111111111111111111",
      staged: [{ path: "staged.js", change: "modified" }],
      unstaged: [{ path: "unstaged.js", change: "modified" }],
      untracked: ["new.txt"],
      conflicts: [],
      stashes: [],
      recent: [{ sha: "1111111", subject: "Initial commit" }],
      files: ["staged.js", "unstaged.js", "new.txt"],
      added: 0,
      removed: 0,
    });
  });

  it("reads the open repository again without a path, and says when none is open", async () => {
    const { host, git } = await mount({ script: repository() });
    await expect(host.command("endue.git.state")).rejects.toThrow("No repository is open");
    await host.command("endue.git.status", { path: ROOT });
    const reads = git.of("status").length;
    const state = (await host.command("endue.git.state")) as { root: string; staged: unknown[] };
    expect(state.root).toBe(ROOT);
    expect(state.staged).toEqual([]);
    expect(git.of("status")).toHaveLength(reads + 1);
  });

  it("offers agents the state and the operations, the irreversible ones marked", () => {
    const commands = manifest().contributes?.commands ?? [];
    const agent = commands.filter((c) => c.agent).map((c) => c.id.replace("endue.git.", ""));
    expect(agent).toEqual([
      "status",
      "state",
      "stage",
      "unstage",
      "discard",
      "discard-patch",
      "commit",
      "fetch",
      "pull",
      "push",
      "checkout",
      "branches",
      "commits",
      "diff-text",
      "stash",
      "stash-pop",
      "stash-drop",
    ]);
    const marked = (flag: "readOnly" | "irreversible") =>
      commands.filter((c) => c[flag]).map((c) => c.id);
    expect(marked("readOnly")).toEqual([
      "endue.git.state",
      "endue.git.branches",
      "endue.git.commits",
      "endue.git.diff-text",
    ]);
    // A commit, a pull and a checkout change history or the work tree and run the repository's
    // hooks; restoring a patch writes files. Each waits for the person when an agent asks.
    expect(marked("irreversible")).toEqual([
      "endue.git.restore-patch",
      "endue.git.commit",
      "endue.git.pull",
      "endue.git.push",
      "endue.git.checkout",
      "endue.git.stash-drop",
    ]);
    expect(commands.find(({ id }) => id === "endue.git.stash-drop")?.args?.required).toEqual([
      "ref",
    ]);
  });
});
