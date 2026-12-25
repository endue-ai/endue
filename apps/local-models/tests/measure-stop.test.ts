// What ends a run early: memory that runs short, and Stop. Neither leaves a server behind.
import { afterEach, describe, expect, it, vi } from "vitest";
import { GIB, type Measuring, mountMeasure, sysctl } from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  await mounted?.close();
  mounted = undefined;
});

const KIB = 1024 ** 2; // a GiB in ps' KiB

describe("a run that ends early", () => {
  it("critical memory pressure ends the run and keeps a stopped record", async () => {
    mounted = await mountMeasure({ llama: { loadMs: 60_000, rss: 2 * KIB } });
    const { app, bridge, clock, measure } = mounted;
    const running = measure.run(mounted.file());
    await vi.waitFor(() => expect(mounted?.engines()).toBe(1));
    expect(app.S.get().measuring).toMatchObject({ step: "load" });

    // It grows, the OS says warning, then critical.
    const [server] = bridge.machine.processes;
    if (!server) throw new Error("no server");
    server.rss = 5 * KIB;
    bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(2);
    const { spawns } = mounted;
    const looks = () => spawns("/usr/sbin/sysctl").length;
    const before = looks();
    const time = setInterval(() => clock.advance(250), 5);
    await vi.waitFor(() => expect(looks()).toBeGreaterThan(before + 2));
    expect(mounted.engines()).toBe(1);
    server.rss = 11.5 * KIB;
    bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(4);

    const result = await running.finally(() => clearInterval(time));
    expect(result?.text).toBe("Stopped: memory ran short at 11.5 GB");
    expect(result?.record).toMatchObject({
      outcome: "stopped",
      loadMs: null,
      prompts: [],
      contextTokens: null,
      memory: { peakBytes: 11.5 * GIB, pressure: "critical" },
    });
    expect(mounted.engines()).toBe(0);
    expect(app.S.get().engines).toEqual([]);
    expect(mounted.chats).toEqual([]);

    const [file] = Object.values(mounted.kept());
    expect(file.records).toEqual([result?.record]);
    expect(measure.verdict(mounted.file())).toMatchObject({ kind: "stopped", fit: "unknown" });
    expect(measure.correction()).toEqual({ factor: 1, count: 0 });
  });

  it("Stop during any step unloads the model and leaves no server process", async () => {
    const steps = [
      { during: "the load", loadMs: 60_000, chat: -1, step: { step: "load" } },
      { during: "the first prompt", chat: 0, step: { step: "prompt", prompt: "short", repeat: 1 } },
      { during: "a repeat", chat: 4, step: { step: "prompt", prompt: "long", repeat: 2 } },
    ];
    for (const { during, loadMs, chat, step } of steps) {
      let reached = false;
      mounted = await mountMeasure({
        llama: {
          ...(loadMs ? { loadMs } : {}),
          onChat(n) {
            if (n !== chat) return;
            reached = true;
            return new Promise(() => {});
          },
        },
      });
      const { app, bridge, measure } = mounted;
      const running = measure.run(mounted.file());
      await vi.waitFor(
        () => {
          expect(mounted?.engines(), during).toBe(1);
          expect(reached || chat < 0, during).toBe(true);
        },
        { timeout: 8000 },
      );
      expect(app.S.get().measuring, during).toMatchObject(step);
      expect(app.S.get().engines, during).toHaveLength(1);

      await measure.stop();
      expect(await running, during).toBeUndefined();
      expect(mounted.engines(), during).toBe(0);
      await vi.waitFor(() => expect(bridge.running(), during).toEqual([]));
      expect(bridge.machine.processes, during).toEqual([]);
      expect(app.S.get().engines, during).toEqual([]);
      expect(app.S.get().measuring, during).toBeNull();
      expect(mounted.kept(), during).toEqual({});
      await mounted.close();
    }
  }, 30_000);
});
