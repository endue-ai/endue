import { describe, expect, it } from "vitest";
import { AGENT, bootFrames, glowFrames, offset, PIECE, SLIDE, total } from "../ui/boot-frames.js";

describe("the desk switching on", () => {
  it("brings a piece in at its own place, out of the edge it stands on", () => {
    expect(offset("left")).toEqual([-SLIDE, 0]);
    expect(offset("right")).toEqual([SLIDE, 0]);
    expect(offset("top")).toEqual([0, -SLIDE]);
    expect(offset("bottom")).toEqual([0, SLIDE]);
    const frames = bootFrames({ from: "left" });
    expect(frames[0]).toMatchObject({
      offset: 0,
      opacity: 0,
      filter: "blur(12px)",
      transform: `translate(${-SLIDE}px, 0px) scale(0.96)`,
    });
    expect(frames.at(-1)).toMatchObject({ offset: 1, opacity: 1, transform: "none" });
  });

  it("never sends a piece through the middle of the screen", () => {
    for (const from of ["left", "right", "top", "bottom"]) {
      for (const frame of bootFrames({ from })) {
        const moves = /translate\((-?\d+)px, (-?\d+)px\)/.exec(String(frame.transform ?? ""));
        if (!moves) continue;
        expect(Math.abs(Number(moves[1])) + Math.abs(Number(moves[2]))).toBeLessThanOrEqual(SLIDE);
      }
    }
  });

  it("grows a piece with no edge where it stands, and rests a waiting agent dim", () => {
    const frames = bootFrames({ opacity: 0.45 });
    expect(frames[0]?.transform).toBe("scale(0.6)");
    expect(frames.at(-1)?.opacity).toBe(0.45);
  });

  it("keeps its offsets in order and lights the outline once", () => {
    const offsets = bootFrames({ from: "top" }).map((f) => f.offset);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    const glow = glowFrames();
    expect(glow[0]?.boxShadow).toBe(glow.at(-1)?.boxShadow);
    expect(glow[1]?.boxShadow).toContain("var(--boot)");
  });

  it("takes longer for an agent than for a part", () => {
    expect(total(AGENT)).toBeGreaterThan(total(PIECE));
  });
});
