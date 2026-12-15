// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { focusOn, joinFocus } from "./answer-with";

/** An element that says it lies at `box`, as a laid-out page would. */
const at = (box: { x: number; y: number; width: number; height: number }) => {
  const element = document.createElement("div");
  element.getBoundingClientRect = () =>
    DOMRect.fromRect({ x: box.x, y: box.y, width: box.width, height: box.height });
  return element;
};

describe("focusOn", () => {
  it("measures elements on the page, cut to the page", () => {
    Object.assign(window, { innerWidth: 800, innerHeight: 600 });
    const focus = focusOn([at({ x: 10, y: 580, width: 200, height: 40 }), null], "write");
    expect(focus).toEqual({ regions: [{ x: 10, y: 580, width: 200, height: 20, kind: "write" }] });
  });

  it("leaves out what a scrolling list hides", () => {
    Object.assign(window, { innerWidth: 800, innerHeight: 600 });
    const list = at({ x: 0, y: 100, width: 300, height: 200 });
    const rows = [
      at({ x: 0, y: 60, width: 300, height: 50 }),
      at({ x: 0, y: 150, width: 300, height: 50 }),
      at({ x: 0, y: 320, width: 300, height: 50 }),
    ];
    expect(focusOn(rows, "read", { within: list, surface: "main" })).toEqual({
      surface: "main",
      regions: [
        { x: 0, y: 100, width: 300, height: 10, kind: "read" },
        { x: 0, y: 150, width: 300, height: 50, kind: "read" },
      ],
    });
  });

  it("joins parts measured apart, the first eight regions", () => {
    const row = { x: 0, y: 0, width: 10, height: 10, kind: "read" as const };
    const many = { regions: Array.from({ length: 6 }, () => row) };
    expect(joinFocus(undefined, many, many)?.regions).toHaveLength(8);
    expect(joinFocus(undefined, undefined)).toBeUndefined();
  });
});
