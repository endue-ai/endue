import { describe, expect, it } from "vitest";
import { join } from "../lib/index.js";
import { proc } from "./fixtures";

/** Numbers in [0, 1) that are the same every run (mulberry32). */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `count` processes, half of them one long chain of parents, and `sockets` listeners of theirs. */
function sample(count: number, sockets: number) {
  const random = seeded(848);
  const any = (n: number) => Math.floor(random() * n);
  const commands = ["worker", "claude", "node /opt/agents/codex.js", "/usr/sbin/daemon", "bash"];
  const processes = [proc(1, 0, { user: "root", command: "/sbin/init" })];
  for (let pid = 2; pid <= count; pid += 1) {
    const parent = pid <= count / 2 ? pid - 1 : 1 + any(pid - 1);
    const tty = any(3) === 0 ? "pts/1" : null;
    processes.push(proc(pid, parent, { command: commands[any(commands.length)], tty }));
  }
  // Children before their parents: the order the rows come in costs nothing more.
  processes.reverse();
  const folders = processes.map(({ pid }) => ({ pid, folder: `/work/${pid % 50}` }));
  const listeners = Array.from({ length: sockets }, (_, at) => ({
    ...{ pid: 1 + any(count), address: "*", port: 3000 + at },
  }));
  return {
    ...{ platform: "linux", user: "person", at: "2026-11-29T09:00:00Z" },
    ...{ processes, folders, listeners },
    runs: [{ runId: "run-1", agent: "codex", pid: 40 }],
    terminals: [{ session: "t-1", title: "bash", pid: 60 }],
  };
}

describe("scale", () => {
  it("joins 2,000 processes and 300 sockets in one pass, and twice the processes take twice the steps", () => {
    const once = join(sample(2000, 300));
    expect(once.processes).toHaveLength(2000);
    expect(once.processes.flatMap((row) => row.listens ?? [])).toHaveLength(300);
    expect(once.processes.find((row) => row.pid === 1000)?.owner.kind).toBe("run");

    const twice = join(sample(4000, 300));
    expect(twice.processes).toHaveLength(4000);
    expect(once.steps).toBeGreaterThanOrEqual(2000 + 300);
    expect(twice.steps).toBeLessThanOrEqual(2 * once.steps + 100);
    // With what the sample before kept, too.
    const again = (count: number, history: typeof once.history) =>
      join({ ...sample(count, 300), history }).steps;
    expect(again(4000, twice.history)).toBeLessThanOrEqual(2 * again(2000, once.history) + 100);
  });
});
