import { describe, expect, it } from "vitest";
import { initials, timeOf } from "./record";

describe("the letters of an avatar", () => {
  it("are the first of the first and of the last word", () => {
    expect(initials("Ada Lovelace")).toBe("AL");
    expect(initials("  ada   king  lovelace ")).toBe("AL");
    expect(initials("dana")).toBe("D");
    expect(initials("Jean-Luc")).toBe("JL");
    expect(initials("Ada Lovelace", 1)).toBe("A");
  });

  it("are those of what stands before the @ of an address, and of a handle after it", () => {
    expect(initials("mina@example.com")).toBe("M");
    expect(initials("mina.park@example.com")).toBe("MP");
    expect(initials("@dana")).toBe("D");
  });

  it("are the given name of a Korean name written in one word", () => {
    expect(initials("김민지")).toBe("민지");
    expect(initials("김민지", 1)).toBe("민");
    expect(initials("남궁민지")).toBe("민지");
    expect(initials("민지")).toBe("민");
    expect(initials("김 민지")).toBe("김민");
    expect(initials("山田 太郎")).toBe("山太");
  });

  it("are whole characters, with their accents, and a question mark for a name with none", () => {
    expect(initials("élodie Ångström")).toBe("ÉÅ");
    expect(initials("𝒜da")).toBe("𝒜");
    expect(initials("(bot) 42")).toBe("B4");
    for (const none of ["", "  ", "…", "🙂"]) expect(initials(none)).toBe("?");
  });
});

describe("when something was", () => {
  const now = new Date(2026, 11, 24, 18, 0).getTime();

  it("is the time today, and the day too before it", () => {
    expect(timeOf(new Date(2026, 11, 24, 9, 40).getTime(), now, "en")).toBe("09:40");
    expect(timeOf(new Date(2026, 11, 24, 0, 5).getTime(), now, "en")).toBe("00:05");
    expect(timeOf(new Date(2026, 11, 23, 23, 59).getTime(), now, "en")).toBe("Dec 23, 23:59");
    expect(timeOf(new Date(2025, 11, 24, 9, 40).getTime(), now, "en")).toBe("Dec 24, 2025, 09:40");
  });

  it("is in the reader's language, from an ISO time too, and nothing where there is none", () => {
    expect(timeOf(new Date(2026, 10, 20, 17, 30).toISOString(), now, "ko")).toBe("11월 20일 17:30");
    for (const none of ["", "soon", Number.NaN]) expect(timeOf(none, now, "en")).toBe("");
  });
});
