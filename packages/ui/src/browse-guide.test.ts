import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRules, type Rule } from "./elements/test-css";
import * as root from "./index";

// Finding a thing, and what was done with it (ADR 0957): the two sheets and their guide.
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const css = `${read("browse.css")}\n${read("record.css")}`;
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
const GUIDE = readFileSync(new URL("../../../docs/design/browse.md", import.meta.url), "utf8");
const block = (language: string) =>
  [...GUIDE.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\``, "gm"))]
    .map((m) => m[1])
    .join("");
const named = (text: string) =>
  new Set([...text.matchAll(/\.((?:desk|is)-[\w-]+)/g)].map((m) => m[1] ?? ""));

describe("ways, trees, pages, finders, faces, histories and stages", () => {
  it("every value is a token: no colour, radius, text size or speed of their own", () => {
    expect(bare).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(bare).not.toMatch(/\b(rgba?|hsla?|oklch|color-mix)\(/i);
    for (const { selector, declarations } of rules)
      for (const [property, value] of Object.entries(declarations)) {
        if (property === "font-size") expect(value, selector).toMatch(/^var\(--desk-text-/);
        if (property === "animation") expect(value, selector).toMatch(/var\(--desk-motion-/);
      }
  });

  it("only the finder floats, and nothing in it moves", () => {
    const shadows = rules.filter((r) =>
      /^(?!inset|none)/.test(r.declarations["box-shadow"] ?? "none"),
    );
    expect(shadows.map((r) => r.selector)).toEqual([".desk-finder"]);
    expect(rule("dialog.desk-finder::backdrop").background).toBe("var(--desk-dialog-scrim)");
    // What is read turns; nothing else has a movement, and nothing changes slowly.
    expect(bare.match(/animation:/g)).toHaveLength(1);
    expect(bare).not.toContain("transition");
  });

  it("a chosen row is a surface, in the text's colour: no fill of ink or of a colour", () => {
    for (const selector of [
      '.desk-tree-row[aria-selected="true"]',
      '.desk-finder-row[aria-selected="true"]',
      '.desk-page[aria-current="page"]',
    ]) {
      const { background, "background-color": color = background } = rule(selector);
      expect(color, selector).toMatch(/^var\(--desk-(row-active-bg|hover)\)$/);
    }
    // The pointer's row is not taken for the one that Enter takes.
    expect(rule(".desk-finder-row:hover").background).toBe("var(--desk-muted)");
  });

  it("only what failed is red, and what is known of it stays quiet", () => {
    const red = rules.filter((r) => r.declarations.color === "var(--desk-danger-text)");
    expect(red.flatMap((r) => parts(r.selector)).every((one) => one.includes(".is-failed"))).toBe(
      true,
    );
    expect(rule(".desk-timeline-row.is-failed .desk-timeline-sub").color).toBe(
      "var(--desk-text-muted)",
    );
  });

  it("a long name ends in an ellipsis in a row and wraps in a sentence", () => {
    for (const selector of [".desk-crumb", ".desk-tree-name", ".desk-finder-name"])
      expect(rule(selector)["text-overflow"], selector).toBe("ellipsis");
    for (const selector of [".desk-timeline-text", ".desk-stage", ".desk-timeline-open"])
      expect(rule(selector)["overflow-wrap"], selector).toBe("anywhere");
    expect(rule(".desk-crumbs")["flex-wrap"]).toBe("wrap");
  });

  it("a finder that is a dialog is not there until it is opened", () => {
    expect(rule("dialog.desk-finder:not([open])").display).toBe("none");
  });

  it("the guide's markup has every class there is, and none there is not", () => {
    const used = new Set(
      [...block("html").matchAll(/class="([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" ")),
    );
    for (const name of named(bare)) expect(used, name).toContain(name);
    const sheets = [
      "components.css",
      "controls.css",
      "data.css",
      "nav.css",
      "patterns.css",
      "errors.css",
      "form.css",
      "overlays.css",
      "answer.css",
      "marks.css",
    ];
    const known = named(`${sheets.map(read).join("\n")} ${bare}`);
    for (const name of [...used, ...named(GUIDE)]) expect(known, name).toContain(name);
  });

  it("the guide calls the functions by their names", () => {
    const [, names = ""] = /import \{ ([^}]+) \} from "@endue-ai\/ui";/.exec(block("js")) ?? [];
    expect(names.split(", ")).toEqual(["initials", "pageNumbers", "timeOf", "treeKeys"]);
    for (const name of [...names.split(", "), "appMark", "combobox"])
      expect(root, name).toHaveProperty(name);
  });
});
