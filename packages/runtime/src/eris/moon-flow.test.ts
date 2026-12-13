// What passes between Eris and a sub-agent at work with her: out, there while it thinks, back.
import { describe, expect, it } from "vitest";
import { BACK_MS, Flows, OUT_MS } from "./moon-flow";
import type { MoonFace } from "./scene";

const moon = (id: string): MoonFace => ({ id, face: () => document.createElement("span") });
const legs = (moons: MoonFace[]) => moons.map((m) => [m.id, m.leg]);

describe("the talk between Eris and her agents", () => {
  it("goes_out_then_waits_while_the_agent_thinks_then_comes_back", () => {
    const flows = new Flows();
    expect(legs(flows.update([moon("a")], 0))).toEqual([["a", "out"]]);
    expect(legs(flows.update([moon("a"), moon("b")], OUT_MS))).toEqual([
      ["a", "there"],
      ["b", "out"],
    ]);
    // a answered: its answer runs back into her, and its face stays until it is in.
    expect(legs(flows.update([moon("b")], OUT_MS + 10))).toEqual([
      ["a", "back"],
      ["b", "out"],
    ]);
    expect(legs(flows.update([moon("b")], OUT_MS + 10 + BACK_MS))).toEqual([["b", "there"]]);
    // How long each has been on its leg: where its message is.
    const at = flows.update([], OUT_MS + 10 + BACK_MS + 300);
    expect(at.map((m) => [m.id, m.leg, m.legMs])).toEqual([["b", "back", 0]]);
  });

  it("an_agent_that_asked_her_something_and_was_answered_goes_out_again", () => {
    const flows = new Flows();
    flows.update([moon("a")], 0);
    expect(legs(flows.update([], 2000))).toEqual([["a", "back"]]);
    expect(legs(flows.update([moon("a")], 2500))).toEqual([["a", "out"]]);
    expect(legs(flows.update([moon("a")], 2500 + OUT_MS))).toEqual([["a", "there"]]);
  });
});
