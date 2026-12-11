import { describe, expect, it } from "vitest";
import { mount, repository, z } from "./harness";

// endue.git.state counts the lines a work tree changed (ADR 0544), for Fleet's card of a run.
const CHANGED = z(
  "# branch.oid 1111111111111111111111111111111111111111",
  "# branch.head main",
  "1 M. N... 100644 100644 100644 1 2 staged.js",
  "1 MM N... 100644 100644 100644 1 2 both.js",
  "2 R. N... 100644 100644 100644 1 2 R100 moved.js\0was.js",
  "? new.txt",
);

describe("endue.git.state lines", () => {
  it("the state counts lines added and removed", async () => {
    const numstat = z(
      "12\t3\tstaged.js",
      "4\t0\tboth.js",
      "1\t1\t",
      "was.js",
      "moved.js",
      "-\t-\tlogo.png",
    );
    const { host, git } = await mount({
      script: repository({
        "status --porcelain": { stdout: CHANGED },
        "diff --numstat": { stdout: numstat },
      }),
    });
    const state = (await host.command("endue.git.state", { path: "/work/Desk" })) as Record<
      string,
      unknown
    >;
    expect(state).toMatchObject({ added: 17, removed: 4 });
    // Each changed path once, whichever lists it is in.
    expect(state.files).toEqual(["staged.js", "both.js", "moved.js", "new.txt"]);
    // Against HEAD, read-only; the fake runner refuses any program but git.
    expect(git.of("diff")).toEqual([["diff", "--numstat", "-z", "HEAD", "--"]]);
  });

  it("compares a repository without a commit with the empty tree", async () => {
    const unborn = z(
      "# branch.oid (initial)",
      "# branch.head main",
      "1 A. N... 000000 100644 100644 0 1 first.js",
    );
    const { host, git } = await mount({
      script: repository({
        "status --porcelain": { stdout: unborn },
        "diff --numstat": { stdout: z("5\t0\tfirst.js") },
      }),
    });
    const state = await host.command("endue.git.state", { path: "/work/New" });
    expect(state).toMatchObject({ added: 5, removed: 0, files: ["first.js"] });
    expect(git.of("diff")[0]?.[3]).toBe("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
  });
});
