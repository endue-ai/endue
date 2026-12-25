// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { mount } from "./harness";
import { family, owned, plan, STARTED } from "./stopping";

const ERIS = { caller: "agent:eris" };

describe("an agent's stop", () => {
  it("an agent's endue.ports.stop signals nothing until the review is confirmed, and its review lists the same processes and ports as the person's", async () => {
    const window = await mount({ computer: family(), hidden: true });
    const { stops } = window.app;
    const asked = window.invoke(
      "endue.ports.stop",
      { pid: 900, started: STARTED, tree: true },
      ERIS,
    );
    await window.pass(30_000, 500);
    expect(window.shown()).toBeGreaterThan(0);
    expect(stops.review?.asker).toBe("agent:eris");
    expect(window.signals).toEqual([]);
    expect(owned(window)).toEqual([]);
    const agents = plan(window);
    stops.cancel();
    await expect(asked).rejects.toMatchObject({ code: "cancelled" });
    expect(window.signals).toEqual([]);

    void stops.open([{ pid: 900, started: STARTED }], { tree: true });
    expect(plan(window)).toEqual(agents);
    stops.cancel();

    // Confirmed: the signal goes, and the agent hears how it ended.
    const again = window.invoke("endue.ports.stop", { pid: 900, started: STARTED }, ERIS);
    await window.settle();
    void stops.confirm();
    await window.pass(6_000);
    expect(window.signals.map(({ pids }) => pids)).toEqual([[900]]);
    expect(await again).toMatchObject({ stopped: [{ pid: 900 }], running: [], free: [4000] });
    window.close();
  });

  it("a started that differs from the process's start time is refused", async () => {
    const window = await mount({ computer: family() });
    const asked = window.invoke(
      "endue.ports.stop",
      { pid: 900, started: "2026-11-29T07:00:00" },
      ERIS,
    );
    await expect(asked).rejects.toMatchObject({ code: "changed" });
    expect(window.app.stops.review).toBeNull();
    for (const wrong of [
      { pid: 900 },
      { pid: "900", started: STARTED },
      { pid: 0, started: STARTED },
    ])
      await expect(
        window.invoke("endue.ports.stop", wrong, ERIS),
        JSON.stringify(wrong),
      ).rejects.toThrow();
    await expect(
      window.invoke("endue.ports.stop", { pid: 999, started: STARTED }, ERIS),
    ).rejects.toMatchObject({ code: "gone" });
    expect(window.signals).toEqual([]);
    window.close();
  });
});
