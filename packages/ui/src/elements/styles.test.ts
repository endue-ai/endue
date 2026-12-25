import { describe, expect, it } from "vitest";
import { cssVariables, layers, tokens } from "../tokens";
import { elements } from "./index";
import { parseRules } from "./test-css";

const known = new Set(Object.keys(cssVariables({ ...tokens, ...layers })));
// Properties that take a colour, and what may sit next to a token in them.
const COLOURED =
  /^(color|background(-color)?|border(-[a-z]+)?(-color)?|outline(-color)?|box-shadow)$/;
const PLAIN = /^(-?[\d.]+(px|%|em|rem)?|solid|none|inherit|transparent|currentcolor|inset)$/i;

// What takes no focus: a number, a card, an edit tier and an icon show, they are not controls.
const UNFOCUSED = new Set(["desk-stat", "desk-card", "desk-edit-tier", "desk-icon"]);
// What has no colour of its own: an icon is drawn in the colour of the text around it.
const BORROWED = new Set(["desk-icon"]);
// What a page may say of an element, no token of a theme's: how high a chart's plot is.
const ASKED = new Set(["--chart-height"]);
const DENSE = [
  "desk-list",
  "desk-table",
  "desk-agenda",
  "desk-stat",
  "desk-markdown",
  "desk-card",
  "desk-universal-view",
];

describe("element styles", () => {
  it("cover every registered element", () => {
    expect(Object.keys(elements)).toEqual([
      "desk-button",
      "desk-input",
      "desk-list",
      "desk-dialog",
      "desk-menu",
      "desk-toast",
      "desk-table",
      "desk-agenda",
      "desk-stat",
      "desk-markdown",
      "desk-card",
      "desk-progress",
      "desk-edit-tier",
      "desk-universal-view",
      "desk-agent-session",
      "desk-icon",
    ]);
  });

  it("desk-list, the five data elements and the universal view style a compact density", () => {
    const styles = elements as Record<string, { styles: string }>;
    for (const name of DENSE) {
      const rules = parseRules(styles[name]?.styles ?? "");
      const compact = rules.filter((rule) =>
        rule.selector.startsWith(':host([density="compact"])'),
      );
      expect(compact.length, name).toBeGreaterThan(0);
    }
  });

  for (const [name, element] of Object.entries(elements)) {
    const rules = parseRules(element.styles);

    it(`${name} names colours only through --desk-* tokens`, () => {
      expect(element.styles).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(element.styles).not.toMatch(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i);
      for (const { selector, declarations } of rules) {
        for (const [property, value] of Object.entries(declarations)) {
          if (!COLOURED.test(property)) continue;
          const rest = value.replace(/var\(--desk-[a-z-]+\)/g, " ").trim();
          for (const word of rest.split(/\s+/).filter(Boolean)) {
            expect(word, `${selector} { ${property}: ${value} }`).toMatch(PLAIN);
          }
        }
      }
    });

    it(`${name} reads only tokens that tokens.ts defines, and never the old accent`, () => {
      const used = [...element.styles.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1]);
      if (!BORROWED.has(name)) expect(used.length).toBeGreaterThan(0);
      for (const property of used)
        if (!ASKED.has(property ?? "")) expect(known).toContain(property);
      expect(used).not.toContain("--desk-accent");
    });

    if (UNFOCUSED.has(name)) continue;
    it(`${name} draws a visible focus ring in the ring token`, () => {
      // The design system's focus width (ADR 0090), or a field's own ring width (ADR 0265), in the
      // theme's ring colour.
      const RING =
        /^var\(--desk-(focus-width|field-focus-ring-width)\) solid var\(--desk-(ring|field-focus-ring)\)$/;
      const rings = rules.filter(
        (rule) =>
          rule.selector.includes(":focus-visible") && RING.test(rule.declarations.outline ?? ""),
      );
      expect(rings.length).toBeGreaterThan(0);
    });
  }
});
