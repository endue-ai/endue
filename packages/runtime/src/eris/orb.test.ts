// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { erisOrb } from "./orb";

describe("Eris at the size of a control", () => {
  test("is one SVG of her dots, her mesh and her gold face, hidden from assistive tech", () => {
    const orb = erisOrb();
    expect(orb.matches("svg.talk-orb")).toBe(true);
    expect(orb.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(orb.getAttribute("aria-hidden")).toBe("true");
    const paths = [...orb.querySelectorAll("g > path")].map((p) => p.getAttribute("class"));
    expect(paths).toEqual(["talk-orb-far", "talk-orb-links", "talk-orb-face", "talk-orb-dots"]);
  });

  test("keeps every dot inside its box, and is the same every time", () => {
    const d = (name: string) => erisOrb().querySelector(`.${name}`)?.getAttribute("d") ?? "";
    const points = [
      ...`${d("talk-orb-dots")}${d("talk-orb-far")}`.matchAll(/M([\d.]+),([\d.]+)h0/g),
    ];
    expect(points).toHaveLength(44);
    for (const [, x, y] of points) {
      expect(Math.hypot(Number(x) - 12, Number(y) - 12)).toBeLessThanOrEqual(10.2);
    }
    expect(d("talk-orb-face")).toMatch(/^M[\d.,]+L[\d.,]+L[\d.,]+Z$/);
    expect(d("talk-orb-links").length).toBeGreaterThan(20);
    expect(d("talk-orb-dots")).toBe(d("talk-orb-dots"));
  });
});
