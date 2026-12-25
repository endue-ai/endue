import { describe, expect, it } from "vitest";
import { fillRange, shareOf } from "./range";

/** A range as far as `fillRange` reads one. */
function range(value: string, min = "", max = "") {
  const set = new Map<string, string>();
  const heard: Array<() => void> = [];
  const input = {
    value,
    min,
    max,
    style: { setProperty: (name: string, at: string) => set.set(name, at) },
    addEventListener: (type: string, listener: () => void) =>
      type === "input" && heard.push(listener),
  };
  return {
    input,
    at: () => set.get("--at"),
    move(to: string) {
      input.value = to;
      for (const each of heard) each();
    },
  };
}

describe("a slider's fill", () => {
  it("is the share of the way from its least to its most", () => {
    expect([shareOf(0, 0, 8), shareOf(2, 0, 8), shareOf(8, 0, 8)]).toEqual([0, 0.25, 1]);
    expect(shareOf(-5, -10, 10)).toBe(0.25);
  });

  it("stays between its ends, and is none where they are one or are no numbers", () => {
    expect([shareOf(-1, 0, 8), shareOf(9, 0, 8)]).toEqual([0, 1]);
    expect([shareOf(3, 3, 3), shareOf(Number.NaN, 0, 8), shareOf(1, 0, Number.NaN)]).toEqual([
      0, 0, 0,
    ]);
  });

  it("follows the person, and code that calls back after it set the value", () => {
    const { input, at, move } = range("500000", "100000", "2000000");
    const fill = fillRange(input as unknown as HTMLInputElement);
    expect(at()).toBe("0.2105");
    move("2000000");
    expect(at()).toBe("1.0000");
    input.value = "100000";
    expect(at()).toBe("1.0000");
    fill();
    expect(at()).toBe("0.0000");
  });

  it("a range with no ends of its own runs from 0 to 100, as the engine has it", () => {
    const { input, at } = range("25");
    fillRange(input as unknown as HTMLInputElement);
    expect(at()).toBe("0.2500");
  });
});
