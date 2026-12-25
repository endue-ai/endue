// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { end, listening, mount, withMore } from "./harness";
import { buttons, owned } from "./stopping";

/** A server an agent's run started under its test runner (602, under run-7's claude). */
const underRun = () => withMore(listening(605, [4100], { ppid: 602, command: "node api.js" }));

describe("through its owner", () => {
  it("a run, a terminal and a container stop through their owners' commands", async () => {
    const cases: Array<[pid: number, started: string, way: string, id: string, args: unknown]> = [
      [605, "2026-11-29T08:00:00", "run", "desk.agents.stop", { runId: "run-7" }],
      [621, "2026-11-29T08:06:12", "terminal", "endue.terminal.interrupt", { session: "t-1" }],
      [
        730,
        "2026-11-29T07:59:00",
        "container",
        "endue.docker-studio.stop",
        { containers: ["shop-web-1"] },
      ],
    ];
    for (const [pid, started, way, id, args] of cases) {
      const window = await mount({ computer: underRun() });
      const { stops } = window.app;
      void stops.open([{ pid, started }]);
      expect(
        stops.review?.entries.map((one) => one.way),
        String(pid),
      ).toEqual([way]);
      void stops.confirm();
      await window.settle();
      expect(owned(window), String(pid)).toEqual([{ id, args }]);
      expect(window.signals).toEqual([]);
      window.close();
    }
  });

  it("the direct signal comes only after the owner's way failed and the person says so", async () => {
    const window = await mount();
    const { stops } = window.app;
    // The tab's shell takes the interrupt, and the server it started goes on.
    void stops.open([{ pid: 621, started: "2026-11-29T08:06:12" }]);
    void stops.confirm();
    await window.pass(3_000);
    expect(stops.review?.direct).toBe(false);
    expect(buttons()).not.toContain("Stop directly");
    await window.pass(3_000);
    expect(stops.review?.phase).toBe("after");
    expect(stops.review?.direct).toBe(true);
    expect(buttons()).toContain("Stop directly");
    await window.pass(10_000, 500);
    expect(window.signals).toEqual([]);
    void stops.direct();
    await window.settle();
    expect(window.signals.map(({ signal, pids }) => [signal, pids])).toEqual([["TERM", [621]]]);
    window.close();
  });

  it("an owner that answers with an error leaves the direct signal to the person too, and one that worked needs none", async () => {
    const failing = await mount();
    failing.computer.sources["endue.docker-studio.stop"] = new Error("docker is not running");
    void failing.app.stops.open([{ pid: 730, started: "2026-11-29T07:59:00" }]);
    void failing.app.stops.confirm();
    await failing.pass(6_000);
    expect(failing.app.stops.review?.direct).toBe(true);
    expect(failing.signals).toEqual([]);
    failing.close();

    const working = await mount();
    working.computer.sources["endue.terminal.interrupt"] = () => end(working.computer, 621);
    void working.app.stops.open([{ pid: 621, started: "2026-11-29T08:06:12" }]);
    const outcome = await Promise.all([working.app.stops.confirm(), working.pass(6_000)]);
    expect(working.app.stops.review?.direct).toBe(false);
    expect(outcome[0]).toMatchObject({ stopped: [{ pid: 621 }], running: [], free: [8000] });
    working.close();
  });
});
