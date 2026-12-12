// Acceptance test of #1283: a count in what she says reads as a word where a number would sound
// stiff: one to ten in Korean and English, digits past ten and in the other languages.
import { describe, expect, it } from "vitest";
import { thingsText } from "./copy";

describe("a count in her words", () => {
  it("a count reads as a word", () => {
    expect(thingsText("ko", 1)).toBe("한 가지");
    expect(thingsText("ko", 3)).toBe("세 가지");
    expect(thingsText("ko", 10)).toBe("열 가지");
    expect(thingsText("ko", 11)).toBe("11가지");
    expect(thingsText("en", 1)).toBe("one thing");
    expect(thingsText("en", 4)).toBe("four things");
    expect(thingsText("en", 12)).toBe("12 things");
    expect(thingsText("ja", 3)).toBe("3件");
    expect(thingsText("de", 3)).toBe("3 Dinge");
  });
});
