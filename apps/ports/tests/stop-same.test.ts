// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $, mount } from "./harness";
import { family, STARTED } from "./stopping";

describe("the same process, or nothing", () => {
  it("a target whose start time changed between the row and the signal gets nothing", async () => {
    const window = await mount({ computer: family() });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }]);
    // The server ended and another program got its id.
    window.computer.processes = window.computer.processes.replace(
      "900 1 900 0 ?? person Sun Nov 29 08:00:00 2026",
      "900 1 900 0 ?? person Sun Nov 29 08:59:30 2026",
    );
    const outcome = await stops.confirm();
    expect(window.spawned.filter(({ read }) => read.startsWith("kill"))).toEqual([]);
    expect(window.signals).toEqual([]);
    expect(stops.review?.skipped).toEqual([
      expect.objectContaining({ pid: 900, reason: "changed" }),
    ]);
    expect(outcome).toMatchObject({ stopped: [], skipped: [{ pid: 900, reason: "changed" }] });
    expect($("#stop").textContent).toMatch(/used again/);
    window.close();
  });

  it("a target whose command changed is refused the same way", async () => {
    const window = await mount({ computer: family() });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }]);
    window.computer.processes = window.computer.processes.replace("node serve.js", "node other.js");
    await stops.confirm();
    expect(window.signals).toEqual([]);
    expect(stops.review?.skipped).toEqual([
      expect.objectContaining({ pid: 900, reason: "changed" }),
    ]);
    expect($("#stop").textContent).toMatch(/program changed/);
    window.close();
  });
});
