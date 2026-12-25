// From the desk's page to the Mac's screen: the desk's own window holds the page at its bottom, so a
// box of the page lies on the screen at the window's left and the page's top, scaled by how many
// points a CSS pixel is; a picture window opens at its Mac window's size, and a picture is drawn
// inside its box keeping its shape.
import { expect, it } from "vitest";
import {
  CHROME,
  containOf,
  deskWindowOf,
  onDesk,
  scaleOf,
  toScreen,
  windowSize,
} from "../ui/screen.js";
import type { MacWindow } from "../ui/windows.js";

const win = (id: number, extra: Partial<MacWindow> = {}): MacWindow => ({
  id,
  pid: id,
  app: "endue",
  bounds: { x: 0, y: 0, width: 800, height: 600 },
  layer: 0,
  onScreen: true,
  ...extra,
});

it("the desk's window is its largest normal window on screen", () => {
  const big = win(2, { desk: true, bounds: { x: 0, y: 25, width: 1440, height: 875 } });
  const windows = [
    win(1, { desk: true }),
    big,
    win(3, { desk: true, layer: 3, bounds: { x: 0, y: 0, width: 3000, height: 2000 } }),
    win(4, { desk: true, onScreen: false, bounds: { x: 0, y: 0, width: 3000, height: 2000 } }),
    win(5, { app: "Mail", bounds: { x: 0, y: 0, width: 3000, height: 2000 } }),
  ];
  expect(deskWindowOf(windows)).toBe(big);
  expect(deskWindowOf([win(5, { app: "Mail" })])).toBeUndefined();
});

it("a box of the page lies under the desk window's title bar, in points", () => {
  const desk = win(2, { desk: true, bounds: { x: 100, y: 50, width: 1440, height: 900 } });
  const page = { w: 1440, h: 875 };
  expect(scaleOf(page, desk)).toBe(1);
  expect(toScreen({ x: 300, y: 200, w: 600, h: 400, page }, desk)).toEqual({
    x: 400,
    y: 275,
    width: 600,
    height: 400,
  });
});

it("a page whose CSS pixels are not points is scaled to them", () => {
  const desk = win(2, { desk: true, bounds: { x: 0, y: 0, width: 1440, height: 900 } });
  const page = { w: 1200, h: 750 };
  expect(scaleOf(page, desk)).toBe(1.2);
  expect(toScreen({ x: 100, y: 100, w: 500, h: 250, page }, desk)).toEqual({
    x: 120,
    y: 120,
    width: 600,
    height: 300,
  });
});

it("a picture window opens at its Mac window's size, the chrome and strip with it", () => {
  const desk = win(2, { desk: true, bounds: { x: 0, y: 25, width: 1440, height: 875 } });
  const page = { w: 1440, h: 875 };
  const bounds = { x: 0, y: 0, width: 900, height: 600 };
  expect(windowSize(bounds, page, desk, 40)).toEqual({
    w: 900 + 2 * CHROME.side,
    h: 600 + CHROME.top + CHROME.side + 40,
  });
});

it("a window larger than the page opens smaller, its picture keeping the window's shape", () => {
  const desk = win(2, { desk: true, bounds: { x: 0, y: 25, width: 1440, height: 875 } });
  const page = { w: 1440, h: 875 };
  const size = windowSize({ x: 0, y: 0, width: 2000, height: 1500 }, page, desk, 40);
  expect(size.h).toBeLessThanOrEqual(Math.ceil(page.h * 0.9));
  const picture = { w: size.w - 2 * CHROME.side, h: size.h - CHROME.top - CHROME.side - 40 };
  expect(picture.w / picture.h).toBeCloseTo(2000 / 1500, 2);
});

it("a picture is drawn in the middle of its box, keeping its shape", () => {
  const box = { x: 0, y: 0, w: 800, h: 600 };
  expect(containOf(box, { w: 1600, h: 800 })).toEqual({ x: 0, y: 100, w: 800, h: 400 });
  expect(containOf(box, { w: 300, h: 600 })).toEqual({ x: 250, y: 0, w: 300, h: 600 });
  expect(containOf(box, undefined)).toBe(box);
});

it("a box of this page is a box of the desk's page, at the desk's zoom", () => {
  const page = { w: 1440, h: 875 };
  const body = { x: 300, y: 200, w: 600, h: 400, page };
  const box = { x: 10, y: 20, w: 100, h: 50 };
  expect(onDesk(box, body, { w: 600, h: 400 })).toEqual({ x: 310, y: 220, w: 100, h: 50, page });
  expect(onDesk(box, body, { w: 1200, h: 800 })).toEqual({ x: 305, y: 210, w: 50, h: 25, page });
});
