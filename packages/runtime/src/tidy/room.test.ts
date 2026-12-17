import { describe, expect, it } from "vitest";
import { shared } from "./layout";
import { covers, roomFor } from "./room";

const AREA = { x: 76, y: 72, w: 1288, h: 716 };
const PLAN = { x: 100, y: 100, w: 700, h: 600 };

describe("a window that covers another", () => {
  it("covers it when it hides more than a sliver", () => {
    expect(covers({ x: 132, y: 132, w: 700, h: 600 }, PLAN)).toBe(true);
    expect(covers({ x: 780, y: 100, w: 500, h: 400 }, PLAN)).toBe(false);
    expect(covers({ x: 900, y: 100, w: 300, h: 300 }, PLAN)).toBe(false);
  });
});

describe("room beside the covered window", () => {
  it("is at its right when that is free, level with its top", () => {
    const to = roomFor({ x: 132, y: 132, w: 500, h: 400 }, PLAN, [], AREA);
    expect(to).toEqual({ x: 812, y: 100, w: 500, h: 400 });
    expect(to && shared(to, PLAN)).toBe(0);
  });

  it("makes the window smaller when the room is, never under the least", () => {
    const wide = { x: 132, y: 132, w: 900, h: 640 };
    expect(roomFor(wide, PLAN, [], AREA)).toEqual({ x: 812, y: 100, w: 552, h: 640 });
    const full = { x: 76, y: 100, w: 1000, h: 600 };
    // 276 px at the right, none at the left: nothing a window fits in.
    expect(roomFor(wide, full, [], AREA)).toBeUndefined();
  });

  it("goes to the left when the covered window lies at the right", () => {
    const right = { x: 700, y: 100, w: 664, h: 600 };
    expect(roomFor({ x: 732, y: 132, w: 500, h: 400 }, right, [], AREA)).toEqual({
      x: 188,
      y: 100,
      w: 500,
      h: 400,
    });
  });

  it("goes where it covers the least of the other windows", () => {
    const top = { x: 76, y: 72, w: 700, h: 300 };
    const mail = { x: 800, y: 72, w: 564, h: 716 };
    // Right of the covered window lies Mail; below it nothing does.
    expect(roomFor({ x: 108, y: 104, w: 500, h: 400 }, top, [mail], AREA)).toEqual({
      x: 76,
      y: 384,
      w: 500,
      h: 400,
    });
  });

  it("has none when the covered window fills the view", () => {
    expect(roomFor({ x: 132, y: 132, w: 500, h: 400 }, AREA, [], AREA)).toBeUndefined();
  });

  it("keeps a small window its size", () => {
    const small = { x: 132, y: 132, w: 300, h: 200 };
    expect(roomFor(small, PLAN, [], AREA)).toEqual({ x: 812, y: 100, w: 300, h: 200 });
  });
});
