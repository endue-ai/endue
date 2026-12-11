// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { KILL, killArgs, send } from "../ui/kill.js";
import { $, mount } from "./harness";
import { buttons, family, filled, STARTED } from "./stopping";

describe("gentle first", () => {
  it("terminate is the only signal before the grace has passed, and Force stop is its own action", async () => {
    const computer = family();
    computer.dies = { 900: "KILL" };
    const window = await mount({ computer });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }]);
    void stops.confirm();
    await window.settle();
    expect(window.signals.map(({ signal, pids }) => [signal, pids])).toEqual([["TERM", [900]]]);
    await window.pass(4_800);
    expect(stops.review?.force).toBe(false);
    expect(buttons()).not.toContain("Force stop");
    await window.pass(1_200);
    expect(stops.review?.phase).toBe("after");
    expect(stops.review?.force).toBe(true);
    expect(filled()).toEqual(["Force stop"]);
    // Offered, and still not sent.
    await window.pass(10_000, 500);
    expect(window.signals.map(({ signal }) => signal)).toEqual(["TERM"]);
    void stops.force();
    await window.pass(2_000);
    expect(window.signals.map(({ signal, pids }) => [signal, pids])).toEqual([
      ["TERM", [900]],
      ["KILL", [900]],
    ]);
    expect(stops.review?.force).toBe(false);
    window.close();
  });

  it("endue.ports.grace sets how long the terminate signal has", async () => {
    const computer = family();
    computer.dies = { 900: "never" };
    const window = await mount({ computer, settings: { grace: 12 } });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }]);
    void stops.confirm();
    await window.pass(11_000);
    expect(stops.review?.phase).toBe("waiting");
    await window.pass(2_000);
    expect(stops.review?.force).toBe(true);
    window.close();
  });

  it("a signal that could not be sent leaves the process running and says so, with nothing more offered", async () => {
    const computer = family();
    const window = await mount({ computer });
    const { stops } = window.app;
    void stops.open([{ pid: 900, started: STARTED }]);
    window.computer.fails = { kill: "permission_denied" };
    const outcome = await stops.confirm();
    expect(outcome).toMatchObject({
      ...{ trouble: true, stopped: [], running: [{ pid: 900 }] },
      ...{ force: false, direct: false },
    });
    expect(stops.review?.phase).toBe("after");
    expect($("#stop").textContent).toContain("The signal could not be sent");
    expect(buttons()).not.toContain("Force stop");
    expect(stops.records()[0]).toMatchObject({ outcome: "running", way: "gentle" });
    window.close();
  });

  it("the signal program gets a fixed signal name and decimal integers", async () => {
    const run = vi.fn(async () => ({ text: "", complained: false, code: 0 }));
    const signal = new AbortController().signal;
    const wrong: Array<[string, unknown[]]> = [
      ["HUP", [900]],
      ["-9", [900]],
      ["TERM; rm", [900]],
      ["TERM", [-1]],
      ["TERM", [0]],
      ["TERM", [1]],
      ["TERM", [900.5]],
      ["TERM", ["900"]],
      ["TERM", ["900 901"]],
      ["TERM", [Number.NaN]],
      ["TERM", []],
    ];
    for (const [name, pids] of wrong) {
      await expect(send(run, name, pids as number[], signal), `${name} ${pids}`).rejects.toThrow();
      expect(() => killArgs(name, pids as number[])).toThrow();
    }
    expect(run).not.toHaveBeenCalled();
    await send(run, "KILL", [900, 901], signal);
    expect(run).toHaveBeenCalledTimes(1);
    const [program] = run.mock.calls[0] as unknown as [{ program: string; args: () => string[] }];
    expect(program.program).toBe(KILL);
    expect(KILL).toBe("/bin/kill");
    expect(program.args()).toEqual(["-s", "KILL", "900", "901"]);
    expect(killArgs("TERM", [42])).toEqual(["-s", "TERM", "42"]);
  });
});
