// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { crowd, listening, mount, withMore } from "./harness";

const pick = (list: Array<{ port: number }>) => list.map(({ port }) => port).sort((a, b) => a - b);

describe("what an agent may ask", () => {
  it("endue.ports.who answers the process, pid, start time, owner and project of a taken port, and free for a free one", async () => {
    const window = await mount();
    const who = (port: unknown) => window.invoke("endue.ports.who", { port });
    expect(await who(5173)).toMatchObject({
      port: 5173,
      free: false,
      listeners: [
        {
          ...{ port: 5173, process: "node", pid: 713, started: "2026-11-29T08:30:02" },
          owner: { kind: "agent", program: "claude", pid: 712 },
          project: { name: "app", branch: "main" },
          ...{ protocol: "tcp", reach: "this computer only" },
        },
      ],
    });
    expect(await who(3000)).toMatchObject({
      listeners: [{ pid: 810, left: { rule: "project-listener" }, reach: "your network" }],
    });
    expect(await who(3001)).toEqual({ port: 3001, free: true });
    for (const wrong of [0, 65_536, 1.5, "ssh", undefined])
      await expect(who(wrong), String(wrong)).rejects.toThrow(/1 to 65535/);
    window.close();
  });

  it("endue.ports.free never names a port a listener holds in the same sample", async () => {
    const window = await mount({ computer: crowd(60) });
    const free = async (args?: Record<string, unknown>) =>
      (await window.invoke("endue.ports.free", args)).ports as number[];
    // 3000 to 3059 are taken: the nearest free ones are around them.
    expect(await free()).toEqual([2999]);
    expect(await free({ near: 3050, count: 3 })).toEqual([3060, 3061, 3062]);
    const held = new Set(window.app.state.rows.map(({ port }) => port));
    for (const near of [1024, 3000, 3030, 3059, 65_535]) {
      const found = await free({ near, count: 20 });
      expect(found, String(near)).toHaveLength(20);
      expect(new Set(found).size).toBe(20);
      for (const port of found) {
        expect(held.has(port), String(port)).toBe(false);
        expect(port).toBeGreaterThanOrEqual(1024);
        expect(port).toBeLessThanOrEqual(65_535);
      }
    }
    for (const wrong of [{ near: 0 }, { near: 70_000 }, { count: 0 }, { count: 21 }])
      await expect(free(wrong), JSON.stringify(wrong)).rejects.toThrow(/ to /);
    window.close();
  });

  it("endue.ports.list filters by project, owner and run", async () => {
    const window = await mount({
      computer: withMore(listening(605, [4100], { ppid: 602, command: "node api.js" })),
    });
    const list = async (args?: Record<string, unknown>) =>
      pick((await window.invoke("endue.ports.list", args)).listeners);
    expect(await list()).toEqual([3000, 4100, 5173, 5174, 6379, 8000, 8080, 9000]);
    expect(await list({ project: "app" })).toEqual([3000, 4100, 5173, 5174]);
    expect(await list({ project: "/Users/person/work/app" })).toEqual([3000, 4100, 5173, 5174]);
    expect(await list({ owner: "container" })).toEqual([8080]);
    expect(await list({ owner: "agent", project: "app" })).toEqual([5173, 5174]);
    expect(await list({ run: "run-7" })).toEqual([4100]);
    expect(await list({ run: "run-99" })).toEqual([]);
    const { at, listeners } = await window.invoke("endue.ports.list");
    expect(Number.isNaN(Date.parse(at))).toBe(false);
    for (const one of listeners) expect(one.started).toMatch(/^2026-11-\d\dT[\d:]{8}$/);
    // The window's filters are the person's: they narrow no answer.
    await window.invoke("endue.ports.filter-left");
    expect(await list()).toHaveLength(8);
    window.close();
  });

  it("a command while the window is hidden takes one sample and starts no timer", async () => {
    const window = await mount({ hidden: true });
    expect(window.spawned).toEqual([]);
    const [list, who] = await Promise.all([
      window.invoke("endue.ports.list"),
      window.invoke("endue.ports.who", { port: 3000 }),
    ]);
    expect(list.listeners).toHaveLength(7);
    expect(who.free).toBe(false);
    const reads = window.spawned.map(({ read }) => read);
    // One read of each program, and git's of each folder.
    expect(reads.filter((read) => !read.startsWith("git")).sort()).toEqual(
      ["lsof folders", "lsof listeners", "ps", "xcode-select"].sort(),
    );
    expect(new Set(reads).size).toBe(reads.length);
    expect(window.clock.pending()).toBe(0);
    // One as new as the pace answers again without another; nothing follows by itself.
    await window.pass(1_500);
    await window.invoke("endue.ports.free");
    expect(window.spawned).toHaveLength(reads.length);
    await window.pass(60_000, 500);
    expect(window.spawned).toHaveLength(reads.length);
    await window.invoke("endue.ports.free");
    expect(window.samples()).toHaveLength(2);
    expect(window.clock.pending()).toBe(0);
    window.close();
  });
});
