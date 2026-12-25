// @vitest-environment jsdom
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { json, listening, mount, START, take, type Window } from "./harness";
import { reads } from "./watching";

/** A wait an agent asked for, and when it was answered. */
function wait(window: Window, args: object) {
  const done: { answer?: unknown; at?: number; error?: unknown } = {};
  window.invoke("endue.ports.wait", args, { caller: "agent:claude" }).then(
    (answer) => Object.assign(done, { answer, at: window.clock.now() - START }),
    (error) => Object.assign(done, { error }),
  );
  return done;
}

describe("endue.ports.wait", () => {
  it("a wait for a port that becomes taken after 3 seconds answers within one sample of it", async () => {
    const window = await mount({ hidden: true });
    const done = wait(window, { port: 4000, state: "taken", timeoutSeconds: 30 });
    await window.pass(3_000);
    expect(done.answer).toBeUndefined();
    take(window.computer, listening(900, [4000], { ppid: 620, command: "node serve.js" }));
    await window.pass(1_000);
    expect(done.at).toBeLessThanOrEqual(4_000);
    expect(done.answer).toMatchObject({
      state: "taken",
      port: 4000,
      listener: { pid: 900, process: "node", owner: { kind: "terminal", session: "t-1" } },
    });
    window.close();
  });

  it("with nothing by the timeout it answers timeout and what holds the port", async () => {
    const window = await mount({ hidden: true });
    const held = wait(window, { port: 8000, state: "free", timeoutSeconds: 5 });
    const free = wait(window, { port: 4000, state: "taken", timeoutSeconds: 2 });
    await window.pass(2_000);
    expect(free.answer).toEqual({ state: "timeout", port: 4000 });
    expect(held.answer).toBeUndefined();
    await window.pass(3_000);
    expect(held.at).toBe(5_000);
    expect(held.answer).toMatchObject({
      state: "timeout",
      port: 8000,
      listener: { pid: 621, process: "python3" },
    });

    // More than 120 seconds is refused by the args schema, and by the command for callers without one.
    const command = json("app.json").contributes.commands.find(
      ({ id }: { id: string }) => id === "endue.ports.wait",
    );
    const valid = new Ajv2020({ strict: false }).compile(command.args);
    expect(valid({ port: 4000, state: "taken", timeoutSeconds: 120 })).toBe(true);
    expect(valid({ port: 4000, state: "taken", timeoutSeconds: 121 })).toBe(false);
    expect(valid({ port: 4000, state: "up" })).toBe(false);
    const refused = wait(window, { port: 4000, state: "taken", timeoutSeconds: 121 });
    await window.settle();
    expect(String(refused.error)).toContain("1 to 120");
    window.close();
  });

  it("while a wait is open only its port is read, every second, and the sampling ends with the last open wait", async () => {
    const window = await mount({ hidden: true });
    const first = wait(window, { port: 4000, state: "taken", timeoutSeconds: 5 });
    const second = wait(window, { port: 4001, state: "taken", timeoutSeconds: 10 });
    await window.pass(5_000);
    expect(first.answer).toEqual({ state: "timeout", port: 4000 });
    expect(reads(window, 4000)).toEqual([0, 1_000, 2_000, 3_000, 4_000]);
    await window.pass(5_000);
    expect(second.answer).toEqual({ state: "timeout", port: 4001 });
    expect(reads(window, 4000)).toHaveLength(5);
    expect(reads(window, 4001)).toEqual([
      0, 1_000, 2_000, 3_000, 4_000, 5_000, 6_000, 7_000, 8_000, 9_000,
    ]);
    // Nothing but those reads ran.
    expect(window.spawned.every(({ read }) => /^lsof port 400[01]$/.test(read))).toBe(true);
    expect(window.asked).toEqual([]);
    const spawned = window.spawned.length;
    await window.pass(60_000, 1_000);
    expect(window.spawned).toHaveLength(spawned);
    window.close();
  });
});
