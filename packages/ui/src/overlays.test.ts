import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRules, type Rule } from "./elements/test-css";
import * as root from "./index";

// What stands over a page, beside it and across it (ADR 0956).
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const css = read("overlays.css");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = parseRules(css);
const parts = (selector: string) => selector.split(/,(?![^(]*\))/).map((one) => one.trim());
/** Every declaration for `selector`, alone or among a list, the first one winning: a wide window's. */
const rule = (selector: string) =>
  Object.assign(
    {},
    ...rules
      .filter((r) => parts(r.selector).includes(selector))
      .map((r) => r.declarations)
      .reverse(),
  ) as Rule["declarations"];
const GUIDE = readFileSync(new URL("../../../docs/design/overlays.md", import.meta.url), "utf8");
const block = (language: string) =>
  [...GUIDE.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\``, "gm"))]
    .map((m) => m[1])
    .join("");
const named = (text: string) =>
  new Set([...text.matchAll(/\.((?:desk|is)-[\w-]+)/g)].map((m) => m[1] ?? ""));

describe("dialogs, sheets, banners and toasts", () => {
  it("every value is a token: no colour, radius, text size, layer or speed of their own", () => {
    expect(bare).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(bare).not.toMatch(/\b(rgba?|hsla?|oklch|color-mix)\(/i);
    for (const { selector, declarations } of rules)
      for (const [property, value] of Object.entries(declarations)) {
        if (property === "font-size") expect(value, selector).toMatch(/^var\(--desk-text-/);
        if (property === "z-index") expect(value, selector).toMatch(/^var\(--desk-z-/);
        if (property === "animation") expect(value, selector).toMatch(/var\(--desk-motion-/);
      }
  });

  it("only what floats has a surface and a shadow of its own: a sheet and a banner are the page's", () => {
    expect(bare).not.toMatch(/box-shadow: (?!none)/);
    expect(rule("dialog.desk-dialog::backdrop").background).toBe("var(--desk-dialog-scrim)");
    expect(rule(".desk-sheet").background).toBe("var(--desk-background)");
    expect(rule(".desk-banner").background).toBe("var(--desk-muted)");
  });

  it("the words of a banner are the text's colour in every tone; its icon has the tone", () => {
    for (const tone of ["", '[data-tone="warning"]', '[data-tone="danger"]'])
      expect(rule(`.desk-banner${tone}`).color ?? "var(--desk-text)").toBe("var(--desk-text)");
    for (const tone of ["warning", "danger"])
      expect(rule(`.desk-banner[data-tone="${tone}"] > .desk-banner-icon`).color).toBe(
        `var(--desk-${tone}-text)`,
      );
  });

  it("a title and a body wrap, and what is long scrolls between the head and the foot", () => {
    for (const selector of [".desk-dialog-title", ".desk-banner > p"])
      expect(rule(selector)["overflow-wrap"], selector).toBe("anywhere");
    // "anywhere" would let a tab or a button in a body break inside its word before the row wraps.
    expect(rule(".desk-dialog-body")["overflow-wrap"]).toBe("break-word");
    expect(rule(".desk-dialog-body")).toMatchObject({ overflow: "auto", "min-height": "0" });
    for (const selector of [".desk-dialog-head", ".desk-dialog-foot"])
      expect(rule(selector).flex, selector).toBe("none");
    // The head's line is there only while something is under it.
    expect(rule(".desk-dialog-head")["border-bottom"]).toBe("1px solid transparent");
    expect(rule(".desk-dialog-head")["animation-timeline"]).toBe("--desk-dialog-body");
  });

  it("a sheet has the list's row where there is no room beside it, and what is hidden stays so", () => {
    const narrow = bare.slice(bare.indexOf("@media (max-width: 640px)"));
    expect(narrow).toMatch(/> \.desk-sheet \{\s*position: absolute;\s*inset: 0;/);
    // What it covers is not only out of sight: Tab does not go there.
    expect(narrow).toMatch(/:has\([^{]+> :not\(\.desk-sheet\) \{\s*visibility: hidden;/);
    for (const selector of [".desk-sheet[hidden]", ".desk-banner[hidden]"])
      expect(rule(selector).display, selector).toBe("none");
  });

  it("nothing moves for a person who asked for less motion", () => {
    const moving = bare.slice(bare.indexOf("@media (prefers-reduced-motion: no-preference)"));
    expect(bare.match(/animation:/g)).toHaveLength(2);
    expect(moving.match(/animation:/g)).toHaveLength(2);
  });

  it("the guide's markup has every class there is, and none there is not", () => {
    const used = new Set(
      [...block("html").matchAll(/class="([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" ")),
    );
    // `toast` draws the stack; a wide dialog is said in words.
    for (const name of named(bare))
      if (!["desk-toasts", "is-wide"].includes(name)) expect(used, name).toContain(name);
    const sheets = [
      "components.css",
      "controls.css",
      "nav.css",
      "patterns.css",
      "errors.css",
      "form.css",
      "answer.css",
    ];
    const known = named(`${sheets.map(read).join("\n")} ${bare}`);
    for (const name of [...used, ...named(GUIDE)]) expect(known, name).toContain(name);
  });

  it("the guide calls the functions by their names", () => {
    const [, names = ""] = /import \{ ([^}]+) \} from "@endue-ai\/ui";/.exec(block("js")) ?? [];
    expect(names.split(", ")).toEqual(["confirmDialog", "openDialog", "toast"]);
    for (const name of names.split(", ")) expect(root, name).toHaveProperty(name);
  });
});
