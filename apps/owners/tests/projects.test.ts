import { describe, expect, it } from "vitest";
import { join, READERS } from "../lib/index.js";
import { input, linux, macos } from "./fixtures";

const rows = (sample: Parameters<typeof join>[0]) =>
  new Map(join(sample).processes.map((row) => [row.pid, row]));

describe("projects", () => {
  it("two agent sessions in two worktrees of one repository give two projects by branch", () => {
    const found = rows(input(macos));
    const main = found.get(712);
    const linked = found.get(722);
    expect([main?.owner.kind, linked?.owner.kind]).toEqual(["agent", "agent"]);
    expect([main?.owner.session, linked?.owner.session]).toEqual(["s-claude-1", "s-codex-1"]);
    const repository = "/Users/person/work/app";
    expect(main?.project).toEqual({ root: repository, repository, branch: "main", linked: false });
    expect(linked?.project).toEqual({
      ...{ root: "/Users/person/work/app-feature", repository },
      ...{ branch: "feature/login", linked: true },
    });
    // A folder inside the work tree is the same project; one outside any names none.
    expect(found.get(604)?.project).toEqual(main?.project);
    expect(found.get(703)).toMatchObject({ folder: "/Users/person/notes" });
    expect(found.get(703)).not.toHaveProperty("project");

    const { parse } = READERS.linux.project;
    expect(parse("/work/app\n/work/app/.git\n/work/app/.git\nHEAD\n")).toEqual({
      ...{ root: "/work/app", repository: "/work/app", branch: null, linked: false },
    });
    expect(parse("/trees/fix\n/srv/app.git/worktrees/fix\n/srv/app.git\nfix\n")).toEqual({
      ...{ root: "/trees/fix", repository: "/srv/app.git", branch: "fix", linked: true },
    });
    // A submodule keeps its folder elsewhere and is no linked worktree.
    const inner = "/work/app/.git/modules/lib";
    expect(parse(`/work/app/lib\n${inner}\n${inner}\nmain\n`)).toEqual({
      ...{ root: "/work/app/lib", repository: "/work/app/lib", branch: "main", linked: false },
    });
    expect(parse("")).toBeNull();
    expect(parse("fatal: not a git repository\n")).toBeNull();
  });

  it("a process whose folder cannot be read keeps its row and says so", () => {
    for (const [from, pid] of [
      [macos, 820],
      [linux, 1502],
    ] as const) {
      const row = rows(input(from)).get(pid);
      expect(row).toMatchObject({ pid, folder: null, owner: { kind: "unknown" } });
      expect(row).not.toHaveProperty("project");
      expect(row).not.toHaveProperty("left");
    }
    // Folders that were never asked for are not folders that cannot be read.
    const { folders: _, ...without } = input(macos);
    expect(rows(without).get(820)).not.toHaveProperty("folder");
    const some = rows({ ...input(macos), foldersOf: [604, 820] });
    expect([some.get(604)?.folder, some.get(820)?.folder]).toEqual([
      ...["/Users/person/work/app/packages/web", null],
    ]);
    expect(some.get(712)).not.toHaveProperty("folder");
    const { parse } = READERS.linux.folders;
    expect(parse("7: /srv/a: b\n8: Permission denied\n")).toEqual([
      { pid: 7, folder: "/srv/a: b" },
      { pid: 8, folder: null },
    ]);
  });

  it("without the developer tools no process has a project, and the answer says why", () => {
    const { parse } = READERS.macos.tools;
    expect(parse(macos.tools)).toBe(true);
    expect(parse("")).toBe(false);
    const { projects: _, ...sample } = input(macos);
    const answer = join({ ...sample, tools: false });
    expect(answer.projects).toBe("no-developer-tools");
    expect(answer.processes.some((row) => row.project)).toBe(false);
    expect(join(sample).projects).toBe("not-read");
    expect(join({ ...input(macos), tools: true }).projects).toBe("read");
  });
});
