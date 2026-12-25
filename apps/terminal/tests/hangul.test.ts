import { describe, expect, it } from "vitest";
import { DRAWN, giveHangul, HANGUL, RANGE, WIDENED, withHangul } from "../ui/hangul.js";
import { DEFAULTS } from "../ui/shell.js";
import { MONOSPACE, terminalOptions } from "../ui/theme.js";

// Hangul in a terminal: a syllable takes two cells (1.2 em) and the system's gothic drew it 0.865 em
// wide, so Korean read as if it were spaced out. The face is that gothic widened to one em.

const dark = { scheme: "dark", contrast: "normal", reducedMotion: false, variables: {} } as const;

/** The code points a unicode-range covers. */
function covers(range: string, point: number): boolean {
  return range.split(",").some((part) => {
    const [from, to = from] = part
      .trim()
      .replace(/^U\+/iu, "")
      .split("-")
      .map((hex) => Number.parseInt(hex, 16));
    return from !== undefined && to !== undefined && point >= from && point <= to;
  });
}
const point = (text: string) => text.codePointAt(0) as number;

/** A page's fonts that keep what they were given, and a face that keeps how it was made. */
function page() {
  const added: Array<{ family: string; source: string; descriptors: Record<string, string> }> = [];
  class Face {
    constructor(
      readonly family: string,
      readonly source: string,
      readonly descriptors: Record<string, string>,
    ) {}
  }
  const doc = { fonts: { add: (face: Face) => added.push(face) } };
  return { doc, Face, added };
}

describe("the face Hangul is drawn in", () => {
  it("is the system's gothic in both weights, widened until a syllable is one em", () => {
    const { doc, Face, added } = page();
    expect(giveHangul(doc, Face)).toBe(true);
    expect(added.map((face) => face.family)).toEqual([HANGUL, HANGUL]);
    expect(added.map((face) => face.descriptors.weight)).toEqual(["100 500", "600 900"]);
    expect(added.map((face) => face.source)).toEqual([
      'local("AppleSDGothicNeo-Regular")',
      'local("AppleSDGothicNeo-Bold")',
    ]);
    for (const face of added) {
      expect(face.descriptors.sizeAdjust).toBe(WIDENED);
      expect(face.descriptors.unicodeRange).toBe(RANGE);
    }
    // 0.865 em times the widening is one em, to a thousandth.
    expect(WIDENED).toBe("115.6%");
    expect((DRAWN * Number.parseFloat(WIDENED)) / 100).toBeCloseTo(1, 3);
  });

  it("is given to a page once, however often it is asked", () => {
    const { doc, Face, added } = page();
    for (let i = 0; i < 5; i++) expect(giveHangul(doc, Face)).toBe(true);
    expect(added).toHaveLength(2);
    // Another page is another page.
    const other = page();
    giveHangul(other.doc, other.Face);
    expect(other.added).toHaveLength(2);
  });

  it("is none where the page cannot take a face, and nothing breaks", () => {
    const { Face } = page();
    expect(giveHangul({}, Face)).toBe(false);
    expect(giveHangul({ fonts: {} }, Face)).toBe(false);
    expect(giveHangul(page().doc, undefined)).toBe(false);
    // An engine that refuses the descriptors.
    class Refuses {
      constructor() {
        throw new SyntaxError("size-adjust");
      }
    }
    const refused = page();
    expect(giveHangul(refused.doc, Refuses)).toBe(false);
    expect(refused.added).toEqual([]);
    // It was not marked as given: a later face that works is taken.
    expect(giveHangul(refused.doc, refused.Face)).toBe(true);
    expect(refused.added).toHaveLength(2);
  });

  it("covers Hangul and nothing else", () => {
    for (const text of ["가", "힣", "한", "ㄱ", "ㅏ", "ㆎ", "ᄀ", "ᇿ", "ꥠ", "ힰ"]) {
      expect(covers(RANGE, point(text)), text).toBe(true);
    }
    // Latin, digits, kana, Han, fullwidth forms and the halfwidth jamo that take one cell.
    for (const text of [
      "a",
      "M",
      "0",
      " ",
      "あ",
      "カ",
      "日",
      "中",
      "Ａ",
      "ﾡ",
      "ￜ",
      "─",
      "█",
      "😀",
    ]) {
      expect(covers(RANGE, point(text)), text).toBe(false);
    }
  });
});

describe("a font stack with the face in it", () => {
  const named = `"${HANGUL}"`;

  it("has it before the generic family that ends the stack", () => {
    expect(withHangul("Menlo, monospace")).toBe(`Menlo, ${named}, monospace`);
    expect(withHangul('"SF Mono",  Menlo ,MONOSPACE')).toBe(
      `"SF Mono",  Menlo, ${named}, MONOSPACE`,
    );
    expect(withHangul("Inter, sans-serif")).toBe(`Inter, ${named}, sans-serif`);
  });

  it("has it last where no generic family ends the stack", () => {
    expect(withHangul("JetBrains Mono")).toBe(`JetBrains Mono, ${named}`);
    expect(withHangul('"Fira Code", Menlo')).toBe(`"Fira Code", Menlo, ${named}`);
    // A generic family alone is a font as any other: the face follows it.
    expect(withHangul("monospace")).toBe(`monospace, ${named}`);
    // A name that only ends like a generic one is a name.
    expect(withHangul("Noto Sans Mono, My-monospace")).toBe(
      `Noto Sans Mono, My-monospace, ${named}`,
    );
    expect(withHangul('"Odd, monospace"')).toBe(`"Odd, monospace", ${named}`);
  });

  it("keeps a stack that names it, and mends one that trails off", () => {
    const once = withHangul("D2Coding, monospace");
    expect(withHangul(once)).toBe(once);
    expect(withHangul(`Menlo, ${named}`)).toBe(`Menlo, ${named}`);
    expect(withHangul("Menlo, ")).toBe(`Menlo, ${named}`);
    expect(withHangul("  Menlo ,, ")).toBe(`Menlo, ${named}`);
    expect(withHangul("")).toBe(named);
    expect(withHangul(" , ")).toBe(named);
  });

  it("keeps a Korean or overlong name as it is", () => {
    expect(withHangul("나눔고딕코딩")).toBe(`나눔고딕코딩, ${named}`);
    const long = `"${"x".repeat(400)}"`;
    expect(withHangul(`${long}, monospace`)).toBe(`${long}, ${named}, monospace`);
  });
});

describe("the terminal's font", () => {
  it("is the platform's monospace with the face before the generic family", () => {
    expect(MONOSPACE).toBe(
      `ui-monospace, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", "Noto Sans Mono", "${HANGUL}", monospace`,
    );
    expect(terminalOptions(DEFAULTS, dark).fontFamily).toBe(MONOSPACE);
  });

  it("is the font the person chose, with the face for the Hangul it lacks", () => {
    const chosen = (fontFamily: string) =>
      terminalOptions({ ...DEFAULTS, fontFamily }, dark).fontFamily;
    expect(chosen("JetBrains Mono")).toBe(`JetBrains Mono, "${HANGUL}"`);
    expect(chosen("D2Coding, monospace")).toBe(`D2Coding, "${HANGUL}", monospace`);
  });
});
