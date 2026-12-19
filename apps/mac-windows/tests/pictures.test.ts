// Which Mac window each picture window shows: a queued picture is taken by the next window, a
// window finds its own again after a restart, and a picture finds its Mac window by id, then by app
// and title.
import { expect, it } from "vitest";
import {
  claim,
  findWindow,
  KEPT,
  pictureOf,
  QUEUED_MS,
  readPictures,
  readQueue,
} from "../ui/pictures.js";
import type { MacWindow } from "../ui/windows.js";

const win = (
  id: number,
  app: string,
  title: string,
  extra: Partial<MacWindow> = {},
): MacWindow => ({
  id,
  pid: id,
  app,
  bundleId: `com.apple.${app.toLowerCase()}`,
  title,
  bounds: { x: 0, y: 0, width: 800, height: 600 },
  layer: 0,
  onScreen: true,
  ...extra,
});
const notes = { window: 9, app: "Notes", bundleId: "com.apple.notes", title: "Plan" };
const mail = { window: 7, app: "Mail", bundleId: "com.apple.mail", title: "Inbox" };

it("a picture names the window, its app and its title", () => {
  expect(pictureOf(win(9, "Notes", "Plan"))).toEqual(notes);
  const { bundleId: _b, ...plain } = win(3, "Tool", "");
  expect(pictureOf(plain)).toEqual({ window: 3, app: "Tool", title: "" });
});

it("reads the settings back, leaving out what is malformed or too old", () => {
  expect(readPictures({ a: notes, b: { window: "x" }, c: null })).toEqual({ a: notes });
  expect(readPictures([notes])).toEqual({});
  const now = 100_000;
  const queue = [
    { ...notes, at: now - QUEUED_MS - 1 },
    { ...mail, at: now - 10 },
    { ...mail, at: "soon" },
  ];
  expect(readQueue(queue, now)).toEqual([{ ...mail, at: now - 10 }]);
  expect(readQueue("x", now)).toEqual([]);
});

it("the next window takes the oldest queued picture, even over an old one of its key", () => {
  const queue = [
    { ...notes, at: 1 },
    { ...mail, at: 2 },
  ];
  const got = claim({ "app@2": mail, "app@3": mail }, queue, "app@2");
  expect(got.took).toBe(true);
  expect(got.picture).toEqual(notes);
  expect(got.pictures).toEqual({ "app@3": mail, "app@2": notes });
  expect(got.queue).toEqual([{ ...mail, at: 2 }]);
});

it("with nothing queued a window shows its own picture, or none", () => {
  expect(claim({ "app@2": notes }, [], "app@2")).toEqual({
    picture: notes,
    pictures: { "app@2": notes },
    queue: [],
    took: false,
  });
  expect(claim({}, [], "app@4")).toEqual({ pictures: {}, queue: [], took: false });
});

it("keeps the last pictures only", () => {
  const many = Object.fromEntries(
    Array.from({ length: KEPT }, (_, n) => [`app@${n + 2}`, { ...mail, window: n }]),
  );
  const got = claim(many, [{ ...notes, at: 1 }], "app@99");
  expect(Object.keys(got.pictures)).toHaveLength(KEPT);
  expect(got.pictures["app@2"]).toBeUndefined();
  expect(got.pictures["app@99"]).toEqual(notes);
});

it("finds the window by id, then by app and title, then the app's only window", () => {
  const plan = win(9, "Notes", "Plan");
  expect(findWindow(notes, [win(1, "endue", "", { desk: true }), plan])).toBe(plan);
  const again = win(19, "Notes", "Plan");
  expect(findWindow(notes, [win(18, "Notes", "Ideas"), again])).toBe(again);
  const only = win(29, "Notes", "Renamed");
  expect(findWindow(notes, [only, win(7, "Mail", "Inbox")])).toBe(only);
  expect(findWindow(notes, [win(18, "Notes", "Ideas"), win(28, "Notes", "Other")])).toBeUndefined();
  expect(findWindow(notes, [win(7, "Mail", "Inbox")])).toBeUndefined();
});
