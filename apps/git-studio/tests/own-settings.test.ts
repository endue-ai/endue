// What a folder's own git settings may start: the runner over the real git program, through a
// bridge that spawns it, on a repository whose local settings name a clean filter.
import { spawn } from "node:child_process";
import { existsSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createOps } from "../ui/ops.js";
import { createHistoryOps } from "../ui/ops-history.js";
import { createRunner } from "../ui/run.js";
import { tempRepo } from "./real-git";

type Listener = (event: { event: string; data: Record<string, unknown> }) => void;

/** `proc.spawn` and its events over the real program, with the person's settings left out. */
function realBridge() {
  const listeners: Listener[] = [];
  let n = 0;
  const emit = (event: string, data: Record<string, unknown>) => {
    for (const listener of listeners) listener({ event, data });
  };
  const bridge = {
    onEvent(listener: Listener) {
      listeners.push(listener);
      return () => {};
    },
    async call(method: string, params: Record<string, unknown>) {
      if (method !== "proc.spawn") return {};
      const procId = `p${++n}`;
      const child = spawn(String(params.command), params.args as string[], {
        cwd: params.cwd as string,
        env: {
          ...process.env,
          ...(params.env as Record<string, string>),
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_CONFIG_NOSYSTEM: "1",
        },
      });
      const out = (stream: string) => (data: Buffer) =>
        emit("proc.output", { procId, stream, data: data.toString("utf8"), encoding: "utf8" });
      child.stdout.on("data", out("stdout"));
      child.stderr.on("data", out("stderr"));
      child.on("close", (code) => emit("proc.exit", { procId, code }));
      return { procId, pid: child.pid };
    },
  };
  return bridge as unknown as Parameters<typeof createRunner>[0];
}

let cleanup: Array<() => void> = [];
afterEach(() => {
  for (const done of cleanup) done();
  cleanup = [];
});

/** A repository whose own settings run a clean filter that leaves a mark when it runs. */
async function filtered() {
  const repo = await tempRepo();
  cleanup.push(repo.done);
  const mark = join(repo.root, ".git", "ran");
  await repo.git("config", "filter.mark.clean", `sh -c 'touch "${mark}"; cat'`);
  writeFileSync(join(repo.root, ".gitattributes"), "a.txt filter=mark\n");
  writeFileSync(join(repo.root, "a.txt"), "two\n");
  // An old time stamp makes git read the file again, through its clean filter.
  utimesSync(join(repo.root, "a.txt"), 0, 0);
  return { ...repo, mark };
}

describe("a folder's own git settings", () => {
  it("start none of their programs while git reads, unless the person trusts the folder", async () => {
    const repo = await filtered();
    const asked: string[] = [];
    const runner = createRunner(realBridge(), {
      trust: async (_cwd, programs) => {
        asked.push(...programs.map((s) => s.key));
        return false;
      },
    });
    const { stdout } = await runner.run(["status", "--porcelain"], { cwd: repo.root });
    expect(stdout).toContain("a.txt");
    expect(asked).toEqual(["filter.mark.clean"]);
    expect(existsSync(repo.mark)).toBe(false);

    const trusting = createRunner(realBridge(), { trust: async () => true });
    await trusting.run(["status", "--porcelain"], { cwd: repo.root });
    expect(existsSync(repo.mark)).toBe(true);
  });

  it("never take a ref, a remote or a start point that begins with a dash as an option", async () => {
    const repo = await tempRepo();
    cleanup.push(repo.done);
    const runner = createRunner(realBridge());
    const history = createHistoryOps(runner, repo.root);
    const ops = createOps(runner, repo.root);
    expect(() => history.createBranch("--orphan=x", "main")).toThrow(/not a branch/);
    expect(() => history.createBranch("x", "--help")).toThrow(/not a start point/);
    expect(() => ops.checkout({ ref: "--detach" })).toThrow(/not a ref/);
    expect(() => ops.fetch({ remote: "--upload-pack=x" })).toThrow(/not a remote/);
    await history.createBranch("topic", "main");
    expect((await repo.git("branch", "--list", "topic")).stdout).toContain("topic");
  });
});
