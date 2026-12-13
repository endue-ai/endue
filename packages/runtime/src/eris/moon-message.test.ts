// The message on a thread between Eris and an agent: out with her task, back with its answer.
import { describe, expect, it } from "vitest";
import { arc } from "./errand-thread";
import { LAND_MS, TRAVEL_MS } from "./moon-flow";
import { messageAt } from "./moon-message";

const her = { x: 0, y: 0 };
const agent = { x: 200, y: 0 };

describe("the message between Eris and an agent", () => {
  it("flies_out_from_her_and_back_from_the_agent_then_lands", () => {
    const out = (ms: number) => messageAt(her, agent, "out", ms, 0.45)?.at.x ?? Number.NaN;
    const back = (ms: number) => messageAt(her, agent, "back", ms, 0.45)?.at.x ?? Number.NaN;
    expect(out(0)).toBe(0);
    expect(out(TRAVEL_MS / 2)).toBeGreaterThan(0);
    expect(out(TRAVEL_MS)).toBeCloseTo(200);
    expect(back(0)).toBe(200);
    expect(back(TRAVEL_MS)).toBeCloseTo(0);
    // It sinks in, then is gone; while the agent thinks there is none.
    expect(messageAt(her, agent, "out", TRAVEL_MS + LAND_MS / 2, 0.45)?.opacity).toBeCloseTo(0.5);
    expect(messageAt(her, agent, "out", TRAVEL_MS + LAND_MS, 0.45)).toBeNull();
    expect(messageAt(her, agent, "there", 100, 0.45)).toBeNull();
  });

  it("rides_a_gentler_arc_than_an_errands", () => {
    const lift = (bend: number) => -arc(her, agent, 0.5, bend).y;
    expect(lift(1)).toBe(50);
    expect(lift(0.45)).toBeCloseTo(22.5);
  });
});
