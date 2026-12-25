// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { $, listening, mount } from "./harness";
import { family, owned, STARTED } from "./stopping";

describe("after a stop", () => {
  it("a port shows as free only once a new sample says so, and what still listens is named", async () => {
    const window = await mount({ computer: family() });
    const { stops, state } = window.app;
    void stops.open([{ pid: 900, started: STARTED }], { tree: true });
    void stops.confirm();
    await window.settle();
    // The signal went; the rows are the last sample's until the next one.
    expect(window.signals).toHaveLength(1);
    expect(state.rows.some(({ port }) => port === 4000)).toBe(true);
    expect(stops.review?.phase).toBe("waiting");
    expect(stops.review?.ports).toBeUndefined();
    // Something else takes 4001 meanwhile.
    const next = listening(950, [4001], { command: "python3 -m http.server 4001" });
    window.computer.processes += next.processes;
    window.computer.listeners += next.listeners;
    await window.pass(6_000);
    expect(stops.review?.phase).toBe("after");
    expect(stops.review?.ports).toEqual({
      free: [4000],
      held: [{ port: 4001, pid: 950, process: "python3" }],
    });
    expect(state.rows.some(({ port }) => port === 4000)).toBe(false);
    expect($("#stop").textContent).toContain("Port 4000 is free.");
    expect($("#stop").textContent).toContain("Port 4001: python3 (950) still listens.");
    window.close();
  });

  it("Start again opens a desk terminal in the folder with the line typed and not run", async () => {
    const window = await mount();
    window.computer.sources["endue.terminal.new"] = () => "t-9";
    const { stops } = window.app;
    void stops.open([{ pid: 800, started: "2026-11-29T07:59:30" }]);
    expect(stops.again(800)).toBeUndefined();
    void stops.confirm();
    await window.pass(6_000);
    expect(stops.again(800)).toEqual({
      folder: "/Users/person",
      line: "/usr/local/bin/cache-server --port 6379 --auth-token <AUTH_TOKEN>",
    });
    expect($("#stop").textContent).toContain("<AUTH_TOKEN>");
    expect($("#stop").textContent).not.toContain("s3cr3t");
    await stops.startAgain(800);
    expect(owned(window)).toEqual([
      { id: "endue.terminal.new", args: { cwd: "/Users/person" } },
      {
        id: "endue.terminal.send",
        args: {
          session: "t-9",
          text: "/usr/local/bin/cache-server --port 6379 --auth-token <AUTH_TOKEN>",
          enter: false,
        },
      },
    ]);
    expect(window.asked.some(({ id }) => id === "endue.terminal.run")).toBe(false);
    window.close();
  });
});
