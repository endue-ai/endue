import { describe, expect, it } from "vitest";
import { join } from "../lib/index.js";
import { type Fixture, input, linux, macos, proc } from "./fixtures";

const KINDS = ["run", "agent", "terminal", "container", "app", "shell", "system", "unknown"];

/** The join of a fixture, row by row as its expected table lists them, and every kind it holds. */
function check(from: Fixture) {
  const answer = join(input(from));
  const rows = answer.processes.map(({ pid, owner, left }) => ({
    ...{ pid, owner },
    ...(left ? { left } : {}),
  }));
  expect(rows).toEqual(from.expected);
  expect(new Set(rows.map((row) => row.owner.kind))).toEqual(new Set(KINDS));
  expect(answer.sources).toEqual([
    ...["processes", "folders", "listeners", "projects"],
    ...["runs", "terminals", "containers", "sessions"],
  ]);
  return new Map(answer.processes.map((row) => [row.pid, row]));
}

describe("owners", () => {
  it("names the expected owner of every process in the macOS fixture", () => {
    const rows = check(macos);
    expect(rows.get(713)?.listens).toEqual([{ address: "127.0.0.1", port: 5173 }]);
    expect(rows.get(730)?.listens).toEqual([{ address: "*", port: 8080 }]);
  });

  it("names the expected owner of every process in the Linux fixture", () => {
    const rows = check(linux);
    expect(rows.get(1400)?.listens).toEqual([{ address: "*", port: 8080 }]);
  });

  it("a listener no process holds is answered beside them, with its container when it is one's", () => {
    const { containers, ...sample } = input(linux);
    const listeners = [{ pid: null, address: "*", port: 8080 }];
    expect(join(input(linux)).unheld).toEqual([
      { address: "127.0.0.53", port: 53, owner: { kind: "unknown" } },
      { address: "*", port: 22, owner: { kind: "unknown" } },
    ]);
    expect(join({ ...sample, containers, listeners }).unheld).toEqual([
      {
        ...{ address: "*", port: 8080 },
        owner: {
          ...{ kind: "container", container: "shop-web-1" },
          ...{ image: "example/web:1.0", stack: "shop" },
        },
      },
    ]);
    expect(join({ ...sample, listeners: undefined }).unheld).toEqual([]);
  });

  it("an application is the program's own bundle, never an argument's", () => {
    const owner = (platform: string, command: string) =>
      join({
        ...{ platform, user: "person", at: "2026-11-29T09:00:00Z" },
        processes: [proc(5, 1, { command })],
      }).processes[0]?.owner;
    const helper = "Contents/Frameworks/My App Helper.app/Contents/MacOS/My App Helper --type=gpu";
    expect(owner("macos", `/Users/person/My Apps/My App.app/${helper}`)).toEqual({
      ...{ kind: "app", name: "My App" },
    });
    for (const command of [
      "/usr/bin/open My.app/Contents/MacOS/My",
      "/opt/tools/open /Applications/My.app/Contents/MacOS/My",
      "/opt/tools/open --at=/Applications/My.app/Contents/MacOS/My",
      "/opt/tools/open ../My.app/Contents/MacOS/My",
      "open /Applications/My.app/Contents/MacOS/My",
    ])
      expect(owner("macos", command), command).toEqual({ kind: "unknown" });
    expect(owner("linux", "/tmp/.mount_BoardsAb12Cd/usr/bin/boards")).toEqual({
      ...{ kind: "app", name: "Boards" },
    });
    expect(owner("linux", "/opt/tools/open /snap/boards/1/boards")).toEqual({ kind: "unknown" });
  });

  it("a table whose parents run in a circle still ends", () => {
    const processes = [proc(5, 6), proc(6, 7, { command: "claude" }), proc(7, 5), proc(8, 8)];
    const answer = join({
      ...{ platform: "macos", user: "person", at: "2026-11-29T09:00:00Z", processes },
    });
    expect(answer.processes.map((row) => row.pid)).toEqual([5, 6, 7, 8]);
    expect(answer.processes[1]?.owner).toEqual({ kind: "agent", program: "claude", pid: 6 });
  });

  it("a process three levels below a desk run's pid is owned by that run", () => {
    const processes = [
      ...[proc(1, 0, { user: "root" }), proc(10, 1), proc(100, 10, { command: "codex exec" })],
      ...[proc(101, 100), proc(102, 101, { tty: "ttys009" }), proc(103, 102)],
    ];
    const runs = [{ runId: "run-3", agent: "codex", sessionId: "s-3", pid: 100 }];
    const sample = { platform: "macos", user: "person", at: "2026-11-29T09:00:00Z", processes };
    const owner = (more: object) =>
      join({ ...sample, ...more }).processes.find((row) => row.pid === 103)?.owner;
    expect(owner({ runs })).toEqual({
      ...{ kind: "run", runId: "run-3", agent: "codex", sessionId: "s-3" },
    });
    // A source that is not given leaves its kind out, and the answer names the sources it had.
    expect(owner({})).toEqual({ kind: "agent", program: "codex", pid: 100 });
    expect(join(sample).sources).toEqual(["processes"]);
  });

  it("a process under an agent program started outside the desk is owned by that agent", () => {
    const sample = { platform: "linux", user: "person", at: "2026-11-29T09:00:00Z" };
    const under = (command: string, more: object = {}) => {
      const tree = [proc(1, 0, { user: "root" }), proc(50, 1, { command: "bash", tty: "pts/4" })];
      const agent = proc(60, 50, { command, tty: "pts/4" });
      const processes = [...tree, agent, proc(61, 60), proc(62, 61)];
      return join({ ...sample, ...more, processes }).processes.at(-1)?.owner;
    };
    const programs = "claude codex gemini grok qwen copilot cursor-agent opencode".split(" ");
    for (const program of programs) {
      const owner = { kind: "agent", program, pid: 60 };
      expect(under(`${program} --resume`)).toEqual(owner);
      expect(under(`/opt/agents/bin/${program}`)).toEqual(owner);
      expect(under(`node /opt/agents/${program}.js --model x`)).toEqual(owner);
    }
    expect(under("vim claude")).toEqual({ kind: "shell", terminal: null });
    expect(under("helper", { agents: ["helper"] })).toEqual({
      ...{ kind: "agent", program: "helper", pid: 60 },
    });
    // Its newest session in its folder, when the caller hands over the sessions it read.
    const session = (id: string, updatedAt: string, more = {}) => ({
      ...{ id, agent: "codex", cwd: "/work/app", updatedAt },
      ...more,
    });
    const sessions = [
      session("old", "2026-11-28T09:00:00Z"),
      session("new", "2026-11-29T08:00:00+09:00"),
      session("claude", "2026-11-29T08:59:00Z", { agent: "claude" }),
      session("elsewhere", "2026-11-29T08:59:00Z", { cwd: "/work/other" }),
    ];
    const folders = [{ pid: 60, folder: "/work/app" }];
    expect(under("codex", { folders, sessions })).toEqual({
      ...{ kind: "agent", program: "codex", pid: 60, session: "new" },
    });
  });

  it("an agent typed into a desk terminal, and a published port held by the engine's app", () => {
    const processes = [
      ...[proc(1, 0, { user: "root" }), proc(20, 1), proc(30, 20, { tty: "ttys001" })],
      ...[proc(31, 30, { command: "claude", tty: "ttys001" }), proc(32, 31)],
      proc(40, 1, { command: "/Applications/My Engine.app/Contents/MacOS/My Engine --vm" }),
      proc(41, 1, { command: "/Applications/My Engine.app/Contents/MacOS/My Engine --ui" }),
    ];
    const kinds = join({
      ...{ platform: "macos", user: "person", at: "2026-11-29T09:00:00Z", processes },
      terminals: [{ session: "t-1", title: "claude", pid: 30 }],
      listeners: [
        { pid: 40, address: "*", port: 5432 },
        { pid: 41, address: "*", port: 53 },
      ],
      containers: [{ name: "db", image: "example/db", ports: ["5432:5432/tcp", "53:53/udp"] }],
    }).processes.map(({ pid, owner }) => [pid, owner]);
    expect(Object.fromEntries(kinds)).toMatchObject({
      30: { kind: "terminal", session: "t-1", title: "claude" },
      32: { kind: "agent", program: "claude", pid: 31 },
      40: { kind: "container", container: "db", image: "example/db" },
      41: { kind: "app", name: "My Engine" },
    });
  });
});
