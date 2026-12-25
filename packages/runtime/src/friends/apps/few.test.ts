import { expect, it } from "vitest";
import { fewOf } from "./few";

it("says the first things in an app, short", () => {
  const items = ["우유", "달걀 한 판", "대파", "두부"].map((text) => ({ text, done: false }));
  expect(fewOf({ items })).toBe("우유, 달걀 한 판, 대파 …");
  expect(fewOf({ items: items.slice(0, 2) })).toBe("우유, 달걀 한 판");
  expect(
    fewOf({
      rows: [
        ["사과", "3"],
        ["", "1"],
      ],
    }),
  ).toBe("사과, 1");
  expect(fewOf({ text: "첫 줄\n\n둘째 **줄**" })).toBe("첫 줄, 둘째 줄");
  expect(fewOf({ items: [{ id: "x1", text: "가".repeat(40) }] })).toBe(`${"가".repeat(19)}…`);
});

it("says nothing of an app with nothing in it, or numbers alone", () => {
  for (const data of [{}, { items: [] }, { items: [{ text: " " }] }, { minutes: 25 }, { a: null }])
    expect(fewOf(data)).toBeUndefined();
});
