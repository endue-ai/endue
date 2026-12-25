// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $, mount } from "./harness";
import { buttons, family, filled, plan, STARTED } from "./stopping";

describe("the stop review", () => {
  it("the review lists every process that will get the signal and the ports that will be free", async () => {
    const window = await mount({ computer: family() });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }]);
    expect(plan(window)).toEqual({
      entries: [{ pid: 900, ports: [4000], way: "signal" }],
      free: [4000],
    });
    expect(stops.review?.entries[0]).toMatchObject({
      ...{ name: "node", user: "person", owner: { kind: "unknown" }, memory: 2048 * 1024 },
      started: STARTED,
    });
    expect($("#stop").hasAttribute("open")).toBe(true);
    expect($("#stop").textContent).toContain("4000");
    expect(filled()).toEqual(["Stop"]);
    expect(buttons()).not.toContain("Force stop");

    // And with everything it started: its worker and the worker's watcher.
    stops.tree(true);
    expect(plan(window)).toEqual({
      entries: [
        { pid: 900, ports: [4000], way: "signal" },
        { pid: 901, ports: [4001], way: "signal" },
        { pid: 902, ports: [], way: "signal" },
      ],
      free: [4000, 4001],
    });
    for (const pid of ["900", "901", "902"]) expect($("#stop").textContent).toContain(pid);
    expect(filled()).toEqual(["Stop"]);
    expect(window.signals).toEqual([]);
    window.close();
  });

  it("a tree is exactly the descendants the process table holds at review time", async () => {
    const window = await mount({ computer: family() });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }], { tree: true });
    // Another process joins the tree after the review was built.
    window.computer.processes +=
      "903 901 903 0 ?? person Sun Nov 29 08:59:00 2026 0.0 1024 sleep 60\n";
    void stops.confirm();
    await window.pass(6_000);
    expect(window.signals).toEqual([
      { signal: "TERM", pids: [900, 901, 902], at: expect.any(Number) },
    ]);
    expect(stops.review?.joined.map(({ pid }) => pid)).toEqual([903]);
    expect($("#stop").textContent).toContain("903");
    window.close();
  });
});
