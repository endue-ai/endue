import { describe, expect, test } from "vitest";
import { fleetOf, Slots, stationPose } from "./satellites";

describe("Eris's delegated moons", () => {
  test("two delegated runs keep independent orbits until each one ends", () => {
    const runs = [
      { runId: "a", state: "running", caller: "desk" },
      { runId: "b", state: "running", caller: "agent:eris" },
      { runId: "c", state: "running", caller: "desk" },
    ] as const;
    const fleet = new Slots();
    const ids = fleetOf(runs, ["a"]);
    expect(ids).toEqual(["a", "b"]);
    const [a, b] = fleet.update(ids, 100);
    if (!a || !b) throw new Error("missing moons");
    expect(fleet.update(["b"], 250)).toEqual([b]);
    expect(fleetOf([{ ...runs[0], state: "done" }, runs[1]], ["a"])).toEqual(["b"]);
    // Each waits at a station of its own out from her limb, so the thread between them shows.
    for (const moon of [a, b]) {
      const at = stationPose(moon, 500, false);
      expect(Math.hypot(at.x, at.y)).toBeGreaterThan(116);
      expect(stationPose(moon, 200, true)).toEqual(stationPose(moon, 2000, true));
    }
    expect(stationPose(a, 500, true).x).toBeGreaterThan(0);
    expect(stationPose(b, 500, true).x).toBeLessThan(0);
  });
});
