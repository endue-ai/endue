// Where on a picture (ADR 0898): a place is 0 to 1000 across and down the picture it is on, and the
// code turns it into the screen's points: on a display left of the main one, on a window, on a
// close-up, and on an older picture when she names it. Requests that run at once keep their own.
import { describe, expect, it } from "vitest";
import { createPictures } from "../ui/pictures.js";
import { createViews } from "../ui/views.js";

const MAIN = { x: 0, y: 0, width: 1440, height: 900 };
const LEFT = { x: -1920, y: -180, width: 1920, height: 1080 };

const pictures = (before?: Iterable<[number, { bounds: typeof MAIN }]>) => {
  let number = 0;
  const next = () => {
    number += 1;
    return number;
  };
  return createPictures(next, async () => MAIN, before);
};

describe("a place on a picture", () => {
  it("is the point of the screen the picture shows there, on any display", async () => {
    const shown = pictures();
    // Before any picture, a place is one on the main display.
    await expect(shown.point({ x: 500, y: 500 })).resolves.toEqual({ x: 720, y: 450 });
    expect(shown.add({ bounds: LEFT })).toBe(1);
    await expect(shown.point({ x: 0, y: 0 })).resolves.toEqual({ x: -1920, y: -180 });
    await expect(shown.point({ x: 250, y: 500 })).resolves.toEqual({ x: -1440, y: 360 });
    // The far edge is still on this display, not the first point of the next one.
    await expect(shown.point({ x: 1000, y: 1000 })).resolves.toEqual({ x: -0.5, y: 899.5 });
    // A close-up is the newest then, and the one before can still be named.
    shown.add({ bounds: { x: 100, y: 200, width: 100, height: 50 } });
    await expect(shown.point({ x: 500, y: 500 })).resolves.toEqual({ x: 150, y: 225 });
    await expect(shown.point({ x: 250, y: 500 }, 1)).resolves.toEqual({ x: -1440, y: 360 });
    await expect(shown.point({ x: 250, y: 500, picture: 1 })).resolves.toEqual({
      x: -1440,
      y: 360,
    });
  });

  it("tells a control's middle as the place that leads back inside it", async () => {
    const shown = pictures();
    for (const bounds of [MAIN, LEFT, { x: 0, y: 0, width: 5120, height: 2880 }]) {
      shown.add({ bounds });
      const place = await shown.places();
      for (let i = 0; i < 40; i += 1) {
        const frame = {
          x: bounds.x + (bounds.width - 12) * (i / 40),
          y: bounds.y + (bounds.height - 12) * (i / 40),
          width: 12,
          height: 12,
        };
        const at = await shown.point(place(frame));
        expect(at.x).toBeGreaterThan(frame.x);
        expect(at.x).toBeLessThan(frame.x + 12);
        expect(at.y).toBeGreaterThan(frame.y);
        expect(at.y).toBeLessThan(frame.y + 12);
      }
      expect(place({ x: bounds.x - 50, y: bounds.y, width: 10, height: 10 })).toBeUndefined();
      expect(place(undefined)).toBeUndefined();
    }
  });

  it("refuses what is not on a picture, screen points among it", async () => {
    const shown = pictures();
    shown.add({ bounds: MAIN });
    for (const at of [
      { x: 1200, y: 10 },
      { x: -1, y: 10 },
      { x: "left", y: 10 },
      { x: Number.NaN, y: 1 },
      {},
      null,
    ])
      await expect(shown.point(at), JSON.stringify(at)).rejects.toThrow(/from 0 to 1000/);
    await expect(shown.point({ x: "500", y: "250" })).resolves.toEqual({ x: 720, y: 225 });
    await expect(shown.point({ x: 1, y: 1 }, 7)).rejects.toThrow(/Picture 7 .* Look again/);
  });

  it("keeps the last twelve, and a part never reaches past its picture", async () => {
    const shown = pictures();
    for (let i = 0; i < 13; i += 1) shown.add({ bounds: MAIN });
    await expect(shown.pictured(1)).rejects.toThrow(/Look again/);
    await expect(shown.pictured(2)).resolves.toEqual({ bounds: MAIN });
    await expect(shown.part({ x: 900, y: 0, width: 500, height: 100 })).resolves.toEqual({
      x: 1296,
      y: 0,
      width: 144,
      height: 90,
    });
    await expect(shown.part({ x: 0, y: 0, width: 0, height: 10 })).rejects.toThrow(/an area/);
  });
});

describe("what each request was shown", () => {
  const eris = (turn: string) => ({ invocationId: "i", caller: "agent:eris", turn });

  it("is its own: two that run at once never share the newest picture", async () => {
    const view = createViews(async () => MAIN);
    const [one, two] = [view(eris("t-1")), view(eris("t-2"))];
    expect(one.pictures.add({ bounds: MAIN })).toBe(1);
    expect(two.pictures.add({ bounds: LEFT })).toBe(2);
    await expect(view(eris("t-1")).pictures.point({ x: 0, y: 0 })).resolves.toEqual({ x: 0, y: 0 });
    await expect(one.pictures.point({ x: 0, y: 0 }, 2)).rejects.toThrow(/Look again/);
  });

  it("starts with what its asker saw last, and never another asker's", async () => {
    const view = createViews(async () => MAIN);
    view(eris("t-1")).pictures.add({ bounds: LEFT });
    const next = view(eris("t-2")).pictures;
    await expect(next.point({ x: 0, y: 0 })).resolves.toEqual({ x: -1920, y: -180 });
    expect(next.add({ bounds: MAIN })).toBe(2);
    const other = view({ invocationId: "i", caller: "agent:other" }).pictures;
    await expect(other.point({ x: 0, y: 0 })).resolves.toEqual({ x: 0, y: 0 });
    // The oldest requests go: what they saw is over.
    for (let i = 0; i < 20; i += 1) view(eris(`t-${10 + i}`));
    await expect(view(eris("t-1")).pictures.point({ x: 0, y: 0 })).resolves.toBeDefined();
  });
});
