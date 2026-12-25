import { expect, it } from "vitest";
import { sizeOf, VALUE_MOST } from "../../store-value";
import { Held, type Stored } from "./held";
import type { Data } from "./side";

const row = (text: string, done = false) => ({ text, done });
const LIST = [row("우유"), row("달걀 한 판"), row("대파"), row("두부 두 모")];

function app(now: Data = {}, pages: string[] = []) {
  const posted: Array<Stored & { window: string }> = [];
  const wrote: Array<[string, unknown]> = [];
  const changes: Data[] = [];
  const keys = new Set(Object.keys(now));
  const held = new Held(
    {
      post: (window, message) => void posted.push({ window, ...message }),
      write: (key, value) => void wrote.push([key, value]),
      changed: (all) => void changes.push(all),
    },
    now,
    pages.map((page) => [page, keys] as const),
  );
  return { held, posted, wrote, changes };
}

it("takes what the person changes, and what it has where nothing was kept", () => {
  const { held, posted, changes } = app();
  expect(held.got("a", "items", undefined)).toBeUndefined();
  expect(changes).toHaveLength(0);
  expect(held.set("a", "items", LIST)).toEqual(LIST);
  expect(changes).toEqual([{ items: LIST }]);
  // The same once more is no change.
  held.set("a", "items", [...LIST]);
  expect(changes).toHaveLength(1);
  // A key the app kept before anybody joined.
  expect(held.got("a", "title", "장")).toBe("장");
  expect(held.now).toEqual({ items: LIST, title: "장" });
  expect(posted).toHaveLength(0);
});

it("hands a page a friend's change, says whose it is and which rows, and writes it", () => {
  const { held, posted, wrote, changes } = app({ items: LIST, title: "장" }, ["a"]);
  const theirs = [row("우유", true), ...LIST.slice(1), row("귤 한 봉지")];
  held.put({ items: theirs, title: "장" }, "민지");
  expect(wrote).toEqual([["items", theirs]]);
  expect(posted).toEqual([
    {
      window: "a",
      type: "desk:stored",
      n: 1,
      key: "items",
      value: theirs,
      touched: [0, 4],
      by: "민지",
    },
  ]);
  expect(changes).toHaveLength(0);
  expect(held.got("b", "items", LIST)).toEqual(theirs);
});

it("keeps a friend's change when the page saved before it had it", () => {
  const { held, posted, changes } = app({ items: LIST }, ["a"]);
  held.put({ items: [...LIST, row("귤 한 봉지")] }, "민지");
  // Drawn from the list without the tangerines, with the eggs ticked.
  const mine = LIST.map((item) => (item.text === "달걀 한 판" ? { ...item, done: true } : item));
  const both = [...mine, row("귤 한 봉지")];
  expect(held.set("a", "items", mine)).toEqual(both);
  expect(changes).toEqual([{ items: both }]);
  // The page draws the friend's first, then both.
  expect(posted.map(({ value }) => value).at(-1)).toEqual(both);
  held.seen("a", 1);
  // It had that already on its way when it saved: what it says of it is late.
  held.seen("a", 2);
  expect(held.set("a", "items", both.slice(1))).toEqual(both.slice(1));
  expect(held.now).toEqual({ items: both.slice(1) });
});

it("takes away what the page showed once it said it has it", () => {
  const { held, changes } = app({ items: LIST }, ["a"]);
  const more = [...LIST, row("귤 한 봉지")];
  held.put({ items: more }, "민지");
  held.seen("a", 1);
  expect(held.set("a", "items", LIST)).toEqual(LIST);
  expect(changes).toEqual([{ items: LIST }]);
});

it("hands the state over once more where the page saved the same as what is on its way", () => {
  const { held, posted, changes } = app({ items: LIST }, ["a"]);
  const more = [...LIST, row("귤 한 봉지")];
  held.put({ items: more }, "민지");
  held.set("a", "items", more);
  expect(changes).toHaveLength(0);
  expect(posted).toHaveLength(2);
  expect(posted[1]?.by).toBeUndefined();
});

it("keeps the windows of one app alike, and no page that does not use the key", () => {
  const { held, posted } = app({ items: LIST }, ["a", "b"]);
  held.got("c", "title", undefined);
  held.set("a", "items", LIST.slice(1));
  expect(posted.map(({ window, touched }) => [window, touched])).toEqual([["b", []]]);
});

it("leaves to the core a value too long for it, and never makes one", () => {
  const { held, changes } = app({ text: "가" }, ["a"]);
  const long = "가".repeat(VALUE_MOST / 3);
  expect(held.set("a", "text", long)).toBe(long);
  expect(changes).toHaveLength(0);
  const half = (letter: string) => [letter.repeat(VALUE_MOST / 2)];
  const two = app({ list: [] }, ["a"]);
  two.held.put({ list: half("a") }, "민지");
  expect(two.held.set("a", "list", half("b"))).toEqual(half("b"));
  expect(sizeOf("가")).toBe(5);
  expect(sizeOf(undefined)).toBe(0);
});

it("forgets a window that answers nothing any more", () => {
  const { held, posted } = app({ n: 0 }, ["a"]);
  for (let n = 1; n <= 500; n += 1) held.put({ n }, "민지");
  expect(posted.length).toBeLessThan(250);
  held.seen("a", 1);
  held.seen("nobody", 1);
});
