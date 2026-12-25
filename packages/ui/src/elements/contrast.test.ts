import { describe, expect, it } from "vitest";
import { cssVariables } from "../tokens";
import { elements } from "./index";
import { contrast, parseRules, resolveToken, tokenOf } from "./test-css";

const values = cssVariables();
// What an element without a background of its own sits on: the page, or a card such as a dialog.
const SURFACES = ["--desk-background", "--desk-card"];
// What sets no colour: an icon is drawn in the colour of the text around it, which its page pairs.
const BORROWED = new Set(["desk-icon"]);

/** Every text colour an element's rules can show, with each background it can show it on. */
function pairs(css: string): { selector: string; text: string; background: string }[] {
  const rules = parseRules(css);
  const host = rules.find((rule) => rule.selector === ":host")?.declarations ?? {};
  const hostText = tokenOf(host.color);
  const hostBackground = tokenOf(host.background ?? host["background-color"]);
  return rules.flatMap(({ selector, declarations }) => {
    const text = tokenOf(declarations.color);
    const background = tokenOf(declarations.background ?? declarations["background-color"]);
    if (!text && !background) return [];
    // A transparent fill (a ghost or outlined component) shows what is under it.
    const solid = (token: string | undefined) =>
      token && resolveToken(values, token) !== "transparent" ? token : undefined;
    const own = solid(background) ?? solid(hostBackground);
    const backgrounds = own ? [own] : SURFACES;
    return backgrounds.map((under) => ({
      selector,
      text: text ?? hostText ?? "--desk-text",
      background: under,
    }));
  });
}

describe("contrast", () => {
  it("is measured the WCAG way", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBe(1);
  });

  for (const [name, element] of Object.entries(elements)) {
    it(`${name} text reaches 4.5:1 under the default tokens`, () => {
      const found = pairs(element.styles);
      if (!BORROWED.has(name)) expect(found.length).toBeGreaterThan(0);
      const failing = found
        .map((pair) => ({
          ...pair,
          ratio: contrast(
            resolveToken(values, pair.text) ?? "",
            resolveToken(values, pair.background) ?? "",
          ),
        }))
        // A scrim or another translucent overlay carries no text of its own.
        .filter((pair) => /^#[0-9a-f]{6}$/i.test(resolveToken(values, pair.background) ?? ""))
        .filter((pair) => !(pair.ratio >= 4.5));
      expect(failing).toEqual([]);
    });
  }
});
