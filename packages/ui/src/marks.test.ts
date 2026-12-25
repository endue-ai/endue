// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_HUES, hueOfIcon } from "./icon-hues";
import { ICONS, type IconName, iconPath } from "./icons";
import { appFace, appLetters, appMark } from "./marks";
import { contrast, parseColor } from "./theme";
import { appMarks, colors } from "./tokens";

const sheet = readFileSync(join(import.meta.dirname, "marks.css"), "utf8");
const between = (one: string, other: string) => {
  const [a, b] = [parseColor(one), parseColor(other)];
  if (!a || !b) throw new Error(`not a colour: ${one} or ${other}`);
  return contrast(a, b);
};
const own = (hue: string) =>
  appMarks[`app${hue[0]?.toUpperCase()}${hue.slice(1)}` as keyof typeof appMarks];

describe("an app's face", () => {
  it("is the icon its manifest names in the colour of that icon's work, with its letters behind", () => {
    expect(appFace({ id: "example.sheets", name: "Sheets", icon: "table" })).toEqual({
      icon: "table",
      hue: "amber",
      letters: "S",
    });
    // An arrow says no kind of work.
    expect(appFace({ id: "example.next", name: "Next", icon: "arrow-right" })).toEqual({
      icon: "arrow-right",
      letters: "N",
    });
  });

  it("is its letters on a plain tile when the manifest names nothing the desk knows", () => {
    // A manifest is written for the desk of another day: an unknown name is no name, never a failure.
    for (const manifest of [
      {},
      { icon: null },
      { icon: "no-such-icon" },
      { icon: "toString" },
      { icon: "Table" },
      { icon: "" },
    ])
      expect(appFace({ id: "example.pocket-ledger", name: "Pocket Ledger", ...manifest })).toEqual({
        letters: "PL",
      });
  });

  it("gives an app that has no name but its id what the id ends in", () => {
    const letters = (id: string, name?: string) => appFace({ id, name }).letters;
    expect(letters("endue.gone")).toBe("G");
    expect(letters("endue.gone", "endue.gone")).toBe("G");
    expect(letters("endue.gone", "  ")).toBe("G");
    expect(letters("plain")).toBe("P");
    expect(letters("")).toBe("?");
  });

  it("is in Eris's gold for her app alone, whoever else names her icon", () => {
    expect(appFace({ id: "endue.eris", icon: "sparkle" }).hue).toBe("eris");
    expect(appFace({ id: "example.eris", icon: "sparkle" }).hue).toBe("indigo");
    expect(APP_HUES).not.toContain("eris");
  });
});

describe("an app's letters", () => {
  it("are one for a word and two for more, in any script, never half a character", () => {
    expect(
      [
        "Git",
        "Git Studio",
        "git studio pro",
        "가계부",
        "나의 가계부",
        "日本語",
        "🧪 Lab",
        "é",
        " ",
      ].map(appLetters),
    ).toEqual(["G", "GS", "GS", "가", "나가", "日", "🧪L", "É", "?"]);
  });
});

describe("a mark", () => {
  it("draws the icon on the hue's tile, says nothing to assistive technology, and holds its badge", () => {
    const mark = appMark(appFace({ id: "a.b", name: "Mail", icon: "mail" }), "md", { text: "3" });
    expect(mark.className).toBe("desk-app-mark is-md");
    expect(mark.dataset.hue).toBe("blue");
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(mark.querySelector("path")?.getAttribute("d")).toBe(iconPath("mail"));
    expect(mark.querySelector("svg")?.getAttribute("data-icon")).toBe("mail");
    expect(mark.querySelector(".desk-app-badge")?.textContent).toBe("3");
    expect(mark.textContent).toBe("3");
    const failed = appMark(appFace({ id: "a.b" }), "lg", { text: "!", tone: "danger" });
    expect(failed.querySelector(".desk-app-badge")?.className).toBe("desk-app-badge is-danger");
  });

  it("has room for one letter in a row, and for two from a window's title up", () => {
    const face = appFace({ id: "a.b", name: "Pocket Ledger" });
    expect(appMark(face, "xs").textContent).toBe("P");
    expect(appMark(face).textContent).toBe("PL");
    expect(appMark(face).dataset.hue).toBeUndefined();
    // Two letters as wide as they are high would reach from edge to edge of a title's tile.
    const wide = appFace({ id: "a.b", name: "나의 가계부" });
    expect(["xs", "sm", "md"].map((size) => appMark(wide, size as "sm").textContent)).toEqual([
      "나",
      "나",
      "나가",
    ]);
  });

  it("draws in the document it is for", () => {
    const other = document.implementation.createHTMLDocument("");
    expect(appMark(appFace({ id: "a.b" }), "sm", undefined, other).ownerDocument).toBe(other);
  });
});

describe("the hues", () => {
  it("each have a token and a rule, and hold their glyph and letters at 4.5:1", () => {
    for (const hue of APP_HUES) {
      const colour = own(hue);
      expect(colour, hue).toMatch(/^#[0-9a-f]{6}$/);
      expect(between(appMarks.appGlyph, colour), hue).toBeGreaterThanOrEqual(4.5);
      expect(sheet).toContain(
        `.desk-app-mark[data-hue="${hue}"] {\n  --hue: var(--desk-app-${hue});\n}`,
      );
    }
  });

  it("stand out from the desk's grounds, dark and light, and from each other", () => {
    for (const ground of [colors.background, colors.card, "#ffffff", "#fefdfb"])
      for (const hue of APP_HUES)
        expect(between(own(hue), ground), `${hue} on ${ground}`).toBeGreaterThanOrEqual(3);
    expect(new Set(APP_HUES.map(own)).size).toBe(APP_HUES.length);
  });

  it("are no colour the desk says a state with", () => {
    const states: string[] = [colors.danger, colors.warning, colors.success, colors.star];
    for (const hue of APP_HUES) expect(states, hue).not.toContain(own(hue));
  });
});

describe("the guide", () => {
  const guide = readFileSync(
    join(import.meta.dirname, "../../../docs/design/app-marks.md"),
    "utf8",
  );
  const named = (text: string) =>
    new Set([...text.matchAll(/(?<![\w-])((?:desk-app|is)-[a-z]+)(?![\w*-])/g)].map((m) => m[1]));

  it("names every class of a mark, and none there is not", () => {
    // `is-sm` is the size a mark has without a class, so the sheet has no rule for it.
    expect(named(guide)).toEqual(new Set([...named(sheet), "is-sm"]));
  });

  it("names each hue's icons, all of them and none of another's", () => {
    const rows = [...guide.matchAll(/^\| `([a-z]+)` \| [^|]+ \| ([^|]+) \| [^|]+ \|$/gm)];
    expect(rows.map(([, hue]) => hue)).toEqual([...APP_HUES]);
    const icons = Object.keys(ICONS) as IconName[];
    for (const [, hue, listed = ""] of rows)
      expect([...listed.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]).sort(), hue).toEqual(
        icons.filter((icon) => hueOfIcon(icon) === hue).sort(),
      );
  });
});

it("every icon of the set can stand on a mark", () => {
  for (const name of Object.keys(ICONS) as IconName[])
    expect(appFace({ id: "a.b", icon: name }).icon, name).toBe(name);
});
