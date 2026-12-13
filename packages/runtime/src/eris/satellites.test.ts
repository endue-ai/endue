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
    // Each goes round her on a place of its own on a wide, tilted orbit, so the thread between them shows.
    for (const moon of [a, b]) {
      const at = stationPose(moon, 500, false);
      // Wide across, shallow up and down: beside her, clear of her card and the edge she sits at.
      expect(Math.abs(at.y)).toBeLessThanOrEqual(64);
      expect(Math.hypot(at.x, at.y)).toBeGreaterThan(60);
      expect(stationPose(moon, 200, true)).toEqual(stationPose(moon, 2000, true));
    }
    expect(stationPose(a, 500, true).x).toBeGreaterThan(0);
    expect(stationPose(b, 500, true).x).toBeLessThan(0);
    // A quarter turn on, a face below her passes in front of her; above her, behind her.
    const later = (moon: typeof a, ms: number) => stationPose(moon, ms, false);
    const sides = [0, 15_000, 30_000, 45_000].map((ms) => later(a, ms));
    expect(sides.some((p) => p.y > 0 && p.z > 0 && p.scale > 1)).toBe(true);
    expect(sides.some((p) => p.y < 0 && p.z < 0 && p.scale < 1)).toBe(true);
  });
});
