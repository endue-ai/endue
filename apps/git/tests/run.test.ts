import { describe, expect, it } from "vitest";
import { type AppContext, defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/index";
import {
  createRunner,
  explain,
  GIT_ENV,
  GIT_FLAGS,
  GIT_SCOPE,
  GitError,
  type RunnerOptions,
} from "../ui/run.js";
import { fakeGit, type Handlers } from "./harness";

/** A runner on a test host whose git is the scripted one (or the handlers given). */
async function runner(options: {
  script?: Parameters<typeof fakeGit>[0];
  handlers?: Handlers;
  settings?: string;
  trust?: RunnerOptions["trust"];
}) {
  const git = fakeGit(options.script ?? (() => ({ stdout: "" })), {
    ...(options.settings ? { settings: options.settings } : {}),
  });
  const host = createTestHost({
    appId: "endue.git",
    handlers: { ...git.handlers, ...options.handlers },
  });
  git.attach(host);
  let ctx: AppContext | undefined;
  await defineUiApp(
    {
      mount(c) {
        ctx = c;
      },
    },
    host.transport,
  );
  await host.settle();
  if (!ctx) throw new Error("no ctx");
  const busy: number[] = [];
  const run = createRunner(ctx.bridge, {
    onBusy: (n) => busy.push(n),
    ...(options.trust ? { trust: options.trust } : {}),
  });
  return { host, git, run, busy, ctx };
}

const b64 = (...bytes: number[]) => btoa(String.fromCharCode(...bytes));

describe("createRunner", () => {
  it("runs git without a shell, with the fixed flags, env and scope, and gathers both streams", async () => {
    const { host, run, busy } = await runner({
      script: ({ args }) =>
        args[0] === "status" ? { stdout: "## main\n", stderr: "warning: x\n" } : undefined,
    });
    const outcome = await run.run(["status", "-sb"], { cwd: "~/repo" });
    expect(outcome).toEqual({ code: 0, signal: null, stdout: "## main\n", stderr: "warning: x\n" });
    expect(host.calls.filter((c) => c.method === "proc.spawn").at(-1)?.params).toEqual({
      command: "git",
      args: [...GIT_FLAGS, "status", "-sb"],
      cwd: "~/repo",
      env: { ...GIT_ENV },
      scope: { ...GIT_SCOPE, commands: ["git"] },
    });
    expect(GIT_ENV.GIT_TERMINAL_PROMPT).toBe("0");
    expect(busy).toEqual([1, 0, 1, 0]);
    expect(run.running()).toBe(0);
  });

  it("keeps output that arrives before the spawn answer names its process", async () => {
    const { host, run } = await runner({
      handlers: {
        "proc.spawn": () => {
          host.emit({
            event: "proc.output",
            data: { procId: "early", stream: "stdout", data: "first", encoding: "utf8" },
          });
          host.emit({ event: "proc.exit", data: { procId: "early", code: 0 } });
          return { procId: "early" };
        },
      },
    });
    const outcome = await run.run(["rev-parse", "HEAD"]);
    expect(outcome.stdout).toBe("first");
  });

  it("keeps nothing of a process no spawn of this page is about to name, and only so much else", async () => {
    const said = (n: number, data: string) => {
      for (let i = 0; i < n; i++)
        host.emit({
          event: "proc.output",
          data: { procId: "p-1", stream: "stdout", data, encoding: "utf8" },
        });
    };
    const { host, run } = await runner({
      handlers: {
        "proc.spawn": () => {
          said(10_000, ".");
          host.emit({ event: "proc.exit", data: { procId: "p-1", code: 0 } });
          return { procId: "p-1" };
        },
      },
    });
    // What a process of the page before this one writes.
    said(10_000, "old");
    await host.settle();
    const outcome = await run.run(["rev-parse", "HEAD"]);
    expect(outcome.stdout).toBe(".".repeat(512));
  });

  it("decodes base64 chunks together, so a character split across two still reads right", async () => {
    const { host, run } = await runner({
      handlers: {
        "proc.spawn": () => {
          setTimeout(() => {
            const out = (data: string) =>
              host.emit({
                event: "proc.output",
                data: { procId: "p", stream: "stdout", data, encoding: "base64" },
              });
            out(b64(0x63, 0x61, 0x66, 0xc3));
            out(b64(0xa9));
            host.emit({ event: "proc.exit", data: { procId: "p", code: 0 } });
          }, 0);
          return { procId: "p" };
        },
      },
    });
    expect((await run.run(["show"])).stdout).toBe("café");
  });

  it("a non-zero exit is a GitError in git's own words, unless the code is allowed", async () => {
    const { run } = await runner({
      script: ({ args }) =>
        args[0] === "rev-parse"
          ? { code: 128, stderr: "fatal: not a git repository (or any parent)\nhint: try again\n" }
          : { code: 1, stdout: "differs\n" },
    });
    const error = await run.run(["rev-parse", "--show-toplevel"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitError);
    expect((error as GitError).message).toBe("not a git repository (or any parent)");
    expect((error as GitError).outcome.code).toBe(128);
    expect(await run.run(["diff", "--quiet"], { ok: [1] })).toMatchObject({ code: 1 });
    expect(explain(["push"], { code: 1, signal: null, stdout: "", stderr: "" })).toBe(
      "git push exited with 1.",
    );
    // The command is named, not the options of git before it.
    const none = { signal: null, stdout: "", stderr: "" };
    expect(explain(["--literal-pathspecs", "diff"], { code: 1, ...none })).toBe(
      "git diff exited with 1.",
    );
    expect(explain(["-c", "core.editor=true", "rebase"], { code: 1, ...none })).toBe(
      "git rebase exited with 1.",
    );
    expect(explain(["push"], { code: null, signal: "term", stdout: "", stderr: "" })).toBe(
      "git push was ended by term.",
    );
  });

  it("a timeout kills the process and says how long it waited; timeoutMs 0 waits", async () => {
    const { git, run } = await runner({ script: () => ({ hang: true }) });
    const error = await run.run(["fetch"], { timeoutMs: 50 }).catch((e: unknown) => e);
    expect((error as GitError).message).toBe("git fetch took longer than 0.05 s.");
    expect(git.killed[0]).toEqual({ procId: "p1", signal: "term" });
    const pending = run.run(["pull"], { timeoutMs: 0 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(run.running()).toBe(1);
    run.cancel();
    const cancelled = await pending.catch((e: unknown) => e);
    expect((cancelled as GitError).cancelled).toBe(true);
    expect((cancelled as GitError).message).toBe("Cancelled.");
    expect(run.running()).toBe(0);
  });

  it("asks once for the grant when it is missing, and reports a refusal in words", async () => {
    let denied = true;
    const { host, run, git } = await runner({
      handlers: {
        "proc.spawn": (params, caller) => {
          if (denied) {
            denied = false;
            throw new StubError("permission_denied", "no grant", params.scope);
          }
          return git.handlers["proc.spawn"]?.(params, caller) ?? { procId: "x" };
        },
        "perm.request": () => ({
          granted: true,
          grant: {
            grantId: "g1",
            permission: GIT_SCOPE,
            duration: "session",
            grantedAt: "2026-10-31T00:00:00Z",
          },
        }),
      },
    });
    await run.run(["status"], { cwd: "~/repo" });
    expect(host.calls.filter((c) => c.method === "perm.request").map((c) => c.params)).toEqual([
      { permission: { ...GIT_SCOPE, commands: ["git"] }, reason: "To run git in ~/repo" },
    ]);
    // The settings read is refused, asked for, and run; then status runs on the grant.
    expect(host.calls.filter((c) => c.method === "proc.spawn")).toHaveLength(3);

    const refused = await runner({
      handlers: {
        "proc.spawn": () => {
          throw new StubError("permission_denied", "no grant");
        },
        "perm.request": () => ({ granted: false }),
      },
    });
    await expect(refused.run.run(["status"])).rejects.toThrow(
      "Could not run git. Permission to do this has not been given.",
    );
    // One refusal is the answer: the person is not asked again for the command itself.
    expect(refused.host.calls.filter((c) => c.method === "perm.request")).toHaveLength(1);

    const unsupported = await runner({
      handlers: {
        "proc.spawn": () => {
          throw new StubError("unsupported", "not served");
        },
      },
    });
    await expect(unsupported.run.run(["status"])).rejects.toThrow(
      "Could not run git. This computer cannot do this.",
    );
  });

  it("runs none of the programs a folder's own settings name unless the person trusts it", async () => {
    const entry = (scope: string, key: string, value: string) => `${scope}\0${key}\n${value}\0`;
    const settings = [
      entry("global", "credential.helper", "osxkeychain"),
      entry("global", "filter.lfs.clean", "git-lfs clean -- %f"),
      entry("local", "filter.lfs.clean", "git-lfs clean -- %f"),
      entry("local", "filter.x.clean", "./run-me"),
      entry("local", "credential.helper", "./helper"),
      entry("local", "core.sshcommand", "./ssh"),
      entry("local", "user.name", "someone"),
    ].join("");
    const asked: string[][] = [];
    const declined = await runner({
      settings,
      trust: async (_cwd, programs) => {
        asked.push(programs.map((s) => s.key));
        return false;
      },
    });
    await declined.run.run(["status"], { cwd: "~/repo" });
    await declined.run.run(["log"], { cwd: "~/repo" });
    expect(asked).toEqual([["filter.x.clean", "credential.helper", "core.sshcommand"]]);
    const flags = declined.git.calls.map((c) => c.args.slice(0, -1));
    expect(flags[0]).toEqual([
      ...["-c", "filter.x.clean=", "-c", "filter.x.required=false"],
      ...["-c", "credential.helper=", "-c", "credential.helper=osxkeychain"],
      ...["-c", "core.sshcommand=ssh"],
    ]);
    expect(flags[1]).toEqual(flags[0]);

    const trusting = await runner({ settings, trust: async () => true });
    await trusting.run.run(["status"], { cwd: "~/repo" });
    expect(trusting.git.calls[0]?.args).toEqual(["status"]);

    const plain = await runner({ settings });
    await plain.run.run(["status"], { cwd: "~/repo" });
    expect(plain.git.calls[0]?.args[0]).toBe("-c");
  });
});
