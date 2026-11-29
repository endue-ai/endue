import { describe, expect, it } from "vitest";
import { join } from "../lib/index.js";
import { proc } from "./fixtures";

const AT = ["2026-11-27T09:00:00Z", "2026-11-28T09:00:00Z", "2026-11-29T09:00:00Z"] as const;
const REPO = { root: "/work/app", repository: "/work/app", branch: "main", linked: false };
const RUN = { runId: "run-9", agent: "codex", sessionId: "s-9" };
const init = proc(1, 0, { user: "root", command: "/sbin/init" });
const base = { platform: "linux", user: "person" };

type Input = Parameters<typeof join>[0];

/** The samples joined one after another, each given what the one before it kept. */
function over(...samples: Partial<Input>[]) {
  let history: Input["history"];
  return samples.map((sample, at) => {
    // What the caller keeps goes through its store as JSON.
    const kept = history && JSON.parse(JSON.stringify(history));
    const answer = join({ ...base, at: AT[at] ?? "", processes: [], history: kept, ...sample });
    history = answer.history;
    return { answer, row: (pid: number) => answer.processes.find((one) => one.pid === pid) };
  });
}

describe("left behind", () => {
  it("a run that ended and a child gone to init is left, was run", () => {
    const tree = [init, proc(20, 1), proc(100, 20), proc(101, 100), proc(102, 101)];
    const orphan = [init, proc(20, 1), proc(102, 1)];
    const ended = [{ runId: RUN.runId, agent: RUN.agent, sessionId: RUN.sessionId }];
    const [running, first, second] = over(
      { processes: tree, runs: [{ ...RUN, pid: 100 }] },
      { processes: orphan, runs: ended },
      { processes: orphan, runs: ended },
    );
    expect(running?.row(102)).toMatchObject({ owner: { kind: "run", ...RUN } });
    expect(running?.row(102)).not.toHaveProperty("left");
    const left = { rule: "owner-ended", since: AT[1], was: { kind: "run", ...RUN } };
    expect(first?.row(102)).toMatchObject({ owner: { kind: "unknown" }, left });
    // Since is when the rule first held, not the sample that says it.
    expect(second?.row(102)?.left).toEqual(left);
    expect(first?.row(20)).not.toHaveProperty("left");

    const held: Array<[Partial<Input>, string]> = [
      [{ terminals: [{ session: "t-1", title: "zsh", pid: 100 }] }, "terminal"],
      [{ processes: tree.with(2, proc(100, 20, { command: "claude" })) }, "agent"],
    ];
    for (const [source, was] of held) {
      const [, gone] = over({ processes: tree, ...source }, { processes: orphan });
      expect(gone?.row(102)?.left).toMatchObject({ rule: "owner-ended", was: { kind: was } });
    }
  });

  it("an agent program that outlives what held it is left, and one that was never held is not", () => {
    const agent = { command: "codex" };
    const holders: Array<[Partial<Input>, string]> = [
      [{ runs: [{ ...RUN, pid: 102 }] }, "run"],
      [{ terminals: [{ session: "t-1", title: "zsh", pid: 100 }] }, "terminal"],
    ];
    for (const [source, was] of holders) {
      const processes = [init, proc(20, 1), proc(100, 20), proc(102, 100, agent)];
      const alone = { processes: [init, proc(102, 1, agent)] };
      const [held, gone] = over({ processes, ...source }, alone);
      expect(held?.row(102)).not.toHaveProperty("left");
      expect(gone?.row(102)).toMatchObject({
        ...{
          owner: { kind: "agent", pid: 102 },
          left: { rule: "owner-ended", was: { kind: was } },
        },
      });
    }
    // Its own earlier row does not hold it, nor does a run that still runs let it go.
    const alone = { processes: [init, proc(102, 1, agent)] };
    const [, again] = over(alone, alone);
    expect(again?.row(102)).not.toHaveProperty("left");
    const run = { ...alone, runs: [{ ...RUN, pid: 102 }] };
    const [, running] = over(run, run);
    expect(running?.row(102)).not.toHaveProperty("left");
  });

  it("on Linux the person's service manager is an init process too", () => {
    const manager = (more = {}) =>
      proc(20, 1, { command: "/usr/lib/systemd/systemd --user", ...more });
    const runs = [{ ...RUN, pid: 100 }];
    const left = (platform: string, parent = manager()) => {
      const tree = [init, parent, proc(90, 20), proc(100, 90), proc(102, 100)];
      const samples = [
        { platform, processes: tree, runs },
        { platform, processes: [init, parent, proc(102, 20)] },
      ];
      return over(...samples)[1]?.row(102)?.left?.rule;
    };
    expect(left("linux")).toBe("owner-ended");
    expect(left("macos")).toBeUndefined();
    expect(left("linux", manager({ command: "/usr/bin/worker --user" }))).toBeUndefined();
    expect(left("linux", manager({ ppid: 5 }))).toBeUndefined();
  });

  it("a process id reused with another start time is a different process", () => {
    const runs = [{ ...RUN, pid: 100 }];
    const before = [init, proc(100, 1), proc(102, 100), proc(103, 100)];
    const reused = proc(102, 1, { started: "2026-11-28T08:59:00", command: "other" });
    const [, first, second] = over(
      { processes: before, runs },
      { processes: [init, reused, proc(103, 1)] },
      { processes: [init, reused, proc(103, 1, { started: "2026-11-29T08:59:00" })] },
    );
    expect(first?.row(102)).toMatchObject({ command: "other", owner: { kind: "unknown" } });
    expect(first?.row(102)).not.toHaveProperty("left");
    expect(first?.row(103)?.left).toMatchObject({ rule: "owner-ended", since: AT[1] });
    // Nor does what was left: 103 is another program now, and nothing is kept of the old one.
    expect(second?.row(102)).not.toHaveProperty("left");
    expect(second?.row(103)).not.toHaveProperty("left");
    expect(JSON.stringify(second?.answer.history)).not.toContain(RUN.runId);
  });

  it("only what the rule names is left", () => {
    const runs = [{ ...RUN, pid: 100 }];
    const pids = [201, 202, 203, 204, 205, 206];
    const seen = [init, proc(20, 1), proc(100, 20), ...pids.map((pid) => proc(pid, 100))];
    const containers = [{ name: "web", image: "example/web", ports: ["8080:80/tcp"] }];
    const orphans = [
      proc(201, 1, { command: "/snap/notes-board/31/bin/notes-board" }),
      proc(202, 1, { command: "/usr/libexec/helper" }),
      proc(203, 1),
      proc(204, 1, { tty: "pts/7" }),
      proc(205, 20),
      proc(206, 1, { user: "other" }),
      // Never seen under an owner: one that listens from a project folder, the same with a folder
      // that cannot be read, one from a folder in no project, and one that does not listen.
      ...[proc(301, 1), proc(302, 1), proc(303, 1), proc(304, 1)],
    ];
    const listeners = [203, 301, 302, 303].map((pid) => ({ pid, address: "*", port: pid }));
    const [, after] = over(
      { processes: seen, runs },
      {
        ...{
          processes: [init, proc(20, 1), ...orphans],
          containers,
          projects: { "/work/app": REPO },
        },
        listeners: [{ pid: 203, address: "*", port: 8080 }, ...listeners.slice(1)],
        folders: [
          { pid: 301, folder: "/work/app" },
          { pid: 302, folder: null },
          { pid: 303, folder: "/work" },
          { pid: 304, folder: "/work/app" },
        ],
      },
    );
    const states = after?.answer.processes.map((row) => [
      row.pid,
      [row.owner.kind, row.left?.rule],
    ]);
    expect(Object.fromEntries(states ?? [])).toMatchObject({
      ...{ 201: ["app", undefined], 202: ["system", undefined], 203: ["container", undefined] },
      ...{ 204: ["shell", undefined], 205: ["unknown", undefined], 206: ["system", undefined] },
      ...{ 301: ["unknown", "project-listener"], 302: ["unknown", undefined] },
      ...{ 303: ["unknown", undefined], 304: ["unknown", undefined] },
    });
    expect(after?.row(301)?.left).toEqual({ rule: "project-listener", since: AT[1] });
    expect(after?.row(302)?.folder).toBeNull();
  });
});
