import { describe, expect, it } from "vitest";
import { merge, same, touched } from "./merge";

const row = (text: string, done = false) => ({ text, done });
const LIST = [row("우유"), row("달걀 한 판"), row("대파"), row("두부 두 모")];
const without = (list: unknown[], at: number) => list.filter((_, i) => i !== at);
const put = (list: unknown[], at: number, item: unknown) => [
  ...list.slice(0, at),
  item,
  ...list.slice(at + 1),
];

describe("two people at one list", () => {
  it("one ticks, the other adds: both are there", () => {
    const owner = put(LIST, 1, row("달걀 한 판", true));
    const friend = [...LIST, row("귤 한 봉지")];
    expect(merge(LIST, owner, friend)).toEqual([...owner, row("귤 한 봉지")]);
  });

  it("each ticks another, and each ticks the same", () => {
    const owner = put(LIST, 0, row("우유", true));
    const friend = put(LIST, 3, row("두부 두 모", true));
    expect(merge(LIST, owner, friend)).toEqual(put(owner, 3, row("두부 두 모", true)));
    expect(merge(LIST, owner, owner)).toEqual(owner);
  });

  it("both add at the end: the owner's first, and one that both hold is there once", () => {
    const owner = [...LIST, row("사과"), row("배")];
    expect(merge(LIST, owner, [...LIST, row("귤")])).toEqual([...owner, row("귤")]);
    expect(merge(LIST, owner, [...LIST, row("사과"), row("감")])).toEqual([...owner, row("감")]);
    // One of them ticked it since, or put it in another place.
    const early = [row("사과", true), ...LIST];
    expect(merge(LIST, [...LIST, row("사과")], early)).toHaveLength(5);
    // Two empty rows are each their own.
    expect(merge([], [["", ""]], [["", ""]])).toHaveLength(1);
    expect(merge([["a"]], [["a"], ["", ""]], [["a"], ["", ""], ["b"]])).toHaveLength(4);
  });

  it("one takes away what the other left alone, and keeps what the other changed", () => {
    const owner = without(LIST, 2);
    expect(merge(LIST, owner, [...LIST, row("귤")])).toEqual([...owner, row("귤")]);
    const ticked = put(LIST, 2, row("대파", true));
    expect(merge(LIST, owner, ticked)).toEqual(ticked);
    expect(merge(LIST, ticked, owner)).toEqual(ticked);
    expect(merge(LIST, [], LIST)).toEqual([]);
  });

  it("one moves an item, the other changes it: it is there once, where it was put", () => {
    const owner = [LIST[3], ...LIST.slice(0, 3)];
    const friend = put(LIST, 3, row("두부 두 모", true));
    const both = [row("두부 두 모", true), ...LIST.slice(0, 3)];
    expect(merge(LIST, owner, friend)).toEqual(both);
    expect(merge(LIST, friend, owner)).toEqual(both);
    const other = [LIST[1], LIST[0], ...LIST.slice(2)];
    expect(merge(LIST, owner, other)).toHaveLength(4);
  });

  it("the same words twice stay two", () => {
    const twice = [row("물"), row("물")];
    const friend = [row("물", true), row("물")];
    expect(merge(twice, [...twice, row("차")], friend)).toEqual([...friend, row("차")]);
  });

  it("one words an item anew, the other ticks it; another in its place is another", () => {
    const worded = put(LIST, 2, row("대파 두 단"));
    const ticked = put(LIST, 2, row("대파", true));
    expect(merge(LIST, worded, ticked)).toEqual(put(LIST, 2, row("대파 두 단", true)));
    const others = [...without(LIST, 2), row("귤"), row("배")];
    expect(merge(LIST, others, ticked)).toEqual([
      LIST[0],
      LIST[1],
      row("대파", true),
      LIST[3],
      row("귤"),
      row("배"),
    ]);
  });

  it("items with an id are known by it, whatever else changed", () => {
    const base = [
      { id: 1, a: "x", b: "y" },
      { id: 2, a: "z", b: "w" },
    ];
    const owner = [{ id: 1, a: "X", b: "y" }, base[1]];
    const friend = [{ id: 1, a: "x", b: "Y" }, base[1]];
    expect(merge(base, owner, friend)).toEqual([{ id: 1, a: "X", b: "Y" }, base[1]]);
  });

  it("the cells of a table's row", () => {
    const base = [
      ["커피", "4500", ""],
      ["빵", "3000", ""],
    ];
    const owner = [["커피", "5000", ""], base[1]];
    const friend = [["커피", "4500", "민지"], base[1], ["", "", ""]];
    expect(merge(base, owner, friend)).toEqual([["커피", "5000", "민지"], base[1], ["", "", ""]]);
  });
});

describe("two people at other things", () => {
  it("counts by name, a field gone in one and changed in the other", () => {
    expect(merge({ a: 1, b: 1 }, { a: 2, b: 1 }, { a: 1, b: 3, c: 1 })).toEqual({
      a: 2,
      b: 3,
      c: 1,
    });
    expect(merge({ a: 1 }, {}, { a: 2 })).toEqual({ a: 2 });
    expect(merge({ a: 1, b: 1 }, { b: 1 }, { a: 1, b: 2 })).toEqual({ b: 2 });
  });

  it("a text line by line, and the owner's where both changed one", () => {
    expect(merge("가\n나\n다", "가\n나!\n다", "가\n나\n다\n라")).toBe("가\n나!\n다\n라");
    expect(merge("가", "가나", "가다")).toBe("가나");
    expect(merge(1, 2, 3)).toBe(2);
  });

  it("nothing yet on one side, or another kind of thing than before", () => {
    expect(merge(undefined, undefined, LIST)).toEqual(LIST);
    expect(merge(undefined, [1], [2])).toEqual([1, 2]);
    expect(merge("x", [1], { a: 1 })).toEqual([1]);
    expect(merge(null, null, 3)).toBe(3);
  });
});

it("a merge read twice changes nothing more", () => {
  const owner = [row("사과"), ...put(LIST, 1, row("달걀 한 판", true))];
  const friend = [...without(LIST, 0), row("귤")];
  const both = merge(LIST, owner, friend);
  expect(merge(friend, both, friend)).toEqual(both);
  expect(merge(owner, both, both)).toEqual(both);
});

it("a long list is put together in time", () => {
  const long = Array.from({ length: 900 }, (_, i) => row(`${i}`));
  const owner = long.map((item, i) => (i % 2 ? item : { ...item, done: true }));
  const friend = [...long.slice(5), row("끝")];
  const at = performance.now();
  const both = merge(long, owner, friend) as unknown[];
  expect(performance.now() - at).toBeLessThan(1500);
  expect(both.at(-1)).toEqual(row("끝"));
});

it("says which are new or other than before", () => {
  expect(touched(LIST, [...put(LIST, 1, row("달걀 한 판", true)), row("귤")])).toEqual([1, 4]);
  expect(touched(LIST, without(LIST, 1))).toEqual([]);
  expect(touched(undefined, LIST)).toEqual([0, 1, 2, 3]);
  expect(touched({ a: 1, b: 2 }, { a: 1, b: 3, c: 1 })).toEqual(["b", "c"]);
  expect(touched("가", "나")).toEqual([]);
  expect(same({ a: 1, b: undefined }, { a: 1 })).toBe(true);
});
