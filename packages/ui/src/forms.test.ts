import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRules, type Rule } from "./elements/test-css";
import * as root from "./index";

// What a person fills in, chooses and presses (ADR 0955).
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const css = ["controls.css", "form.css"].map(read).join("\n");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = parseRules(css);
const parts = (selector: string) => selector.split(/,(?![^(]*\))/).map((one) => one.trim());
/** Every declaration for `selector`, alone or among a list, the last one winning. */
const rule = (selector: string) =>
  Object.assign(
    {},
    ...rules.filter((r) => parts(r.selector).includes(selector)).map((r) => r.declarations),
  ) as Rule["declarations"];
const GUIDE = readFileSync(new URL("../../../docs/design/forms.md", import.meta.url), "utf8");
const block = (language: string) =>
  [...GUIDE.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\``, "gm"))]
    .map((m) => m[1])
    .join("");
const named = (text: string) =>
  new Set([...text.matchAll(/\.((?:desk|is)-[\w-]+)/g)].map((m) => m[1] ?? ""));

describe("forms and controls", () => {
  it("every value is a token: no colour, radius, text size or speed of their own", () => {
    expect(bare).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(bare).not.toMatch(/\b(rgba?|hsla?|oklch)\(/i);
    for (const { selector, declarations } of rules)
      for (const [property, value] of Object.entries(declarations)) {
        if (property === "font-size") expect(value, selector).toMatch(/^var\(--desk-text-/);
        if (/radius$/.test(property) && value !== "0")
          expect(value, selector).toMatch(/^var\(--desk-/);
        if (property === "transition" || property === "animation")
          expect(value, selector).toMatch(/var\(--desk-motion-|^none$/);
      }
  });

  it("a switch is the browser's own check by another look", () => {
    const toggle = rule('.desk-check[role="switch"]');
    expect(toggle).toMatchObject({
      appearance: "none",
      "border-radius": "var(--desk-radius-full)",
    });
    // On, it has the check's own colour, which a design system sets; the knob is the page's.
    const on = rule('.desk-check[role="switch"]:checked');
    expect(on.background).toBe("var(--desk-check-accent)");
    expect(rule('.desk-check[role="switch"]:checked::before').background).toBe(
      "var(--desk-background)",
    );
  });

  it("a name, a hint and the words of a choice wrap; a field gives way to its form", () => {
    for (const selector of [".desk-choice", ".desk-setting-text"])
      expect(rule(selector)["overflow-wrap"], selector).toBe("anywhere");
    for (const selector of [
      ".desk-form-field",
      ".desk-form-field > .desk-field",
      ".desk-form-row",
      ".desk-affix > .desk-field",
      ".desk-combo > .desk-field",
      ".desk-date > .desk-field",
    ])
      expect(rule(selector)["min-width"], selector).toBe("0");
  });

  it("a row of fields and names beside their fields give up their columns in a narrow window", () => {
    const narrow = (width: number) => bare.slice(bare.indexOf(`@media (max-width: ${width}px)`));
    expect(narrow(420)).toMatch(/\.desk-form-row \{\s*grid-template-columns: minmax\(0, 1fr\);/);
    expect(narrow(340)).toMatch(/\.desk-form\.is-side > \.desk-form-field \{\s*display: flex;/);
  });

  it("nothing turns or gives way for a person who asked for less motion", () => {
    const less = bare.slice(bare.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(less).toMatch(/scale: none;/);
    expect(less).toMatch(/\.desk-btn\[aria-busy="true"\]::before \{\s*animation: none;/);
  });

  it("the guide's markup has every class there is, and none there is not", () => {
    const used = new Set(
      [...block("html").matchAll(/class="([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" ")),
    );
    // The functions draw a list and a month; a field with another look is said in words.
    const drawn =
      /^desk-(combo|date|month)(-|$)|^desk-(search|select|menu|row|icon-btn|btn-(danger|quiet))$/;
    for (const name of named(bare)) if (!drawn.test(name)) expect(used, name).toContain(name);
    const sheets = ["components.css", "patterns.css", "errors.css"].map(read).join("\n");
    const known = named(`${sheets} ${bare}`);
    for (const name of [...used, ...named(GUIDE)]) expect(known, name).toContain(name);
  });

  it("the guide calls the functions by their names", () => {
    const [, names = ""] = /import \{ ([^}]+) \} from "@endue-ai\/ui";/.exec(block("js")) ?? [];
    expect(names.split(", ")).toHaveLength(5);
    for (const name of names.split(", ")) expect(root, name).toHaveProperty(name);
  });
});
