import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRules, type Rule } from "./elements/test-css";
import { TEXT_PAIRS } from "./theme/index";

// The parts of a page a person works in, and of an error they can read (ADR 0943).
const SHEETS = ["nav.css", "data.css", "errors.css"] as const;
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const css = SHEETS.map(read).join("\n");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = parseRules(css);
const parts = (selector: string) => selector.split(/,(?![^(]*\))/).map((one) => one.trim());
/** Every declaration for `selector`, alone or among a list, the last one winning. */
const rule = (selector: string) =>
  Object.assign(
    {},
    ...rules.filter((r) => parts(r.selector).includes(selector)).map((r) => r.declarations),
  ) as Rule["declarations"];
const guide = (name: string) =>
  readFileSync(new URL(`../../../docs/design/${name}.md`, import.meta.url), "utf8");
const GUIDES = guide("pages") + guide("errors");

describe("the parts of a page a person works in, and of an error", () => {
  it("every value is a token: no colour, radius or text size of their own", () => {
    expect(bare).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(bare).not.toMatch(/\b(rgba?|hsla?|oklch)\(/i);
    for (const { selector, declarations } of rules)
      for (const property of ["font-size", "border-radius"]) {
        const value = declarations[property];
        if (value && value !== "inherit" && value !== "0")
          expect(value, `${selector} { ${property} }`).toMatch(/var\(--desk-/);
      }
    for (const [, move = ""] of bare.matchAll(/transition: ([^;]+);/g))
      expect(move).toContain("var(--desk-motion-");
  });

  it("a place is a link or a button alike, and the one the person is at takes the row's selection", () => {
    const item = rule(".desk-nav-item");
    // A button's own border, fill, font size and centred words are gone; it is as wide as a link.
    expect(item).toMatchObject({
      border: "0",
      background: "transparent",
      width: "100%",
      "font-size": "var(--desk-text-sm)",
      "text-align": "start",
      "text-decoration": "none",
      "min-height": "var(--desk-control-sm)",
    });
    const here = rule('.desk-nav-item[aria-current]:not([aria-current="false"])');
    expect(here).toMatchObject({
      background: "var(--desk-row-active-bg)",
      color: "var(--desk-row-selected-fg)",
      "box-shadow": "var(--desk-row-active-shadow)",
    });
    expect(rule('.desk-table tbody tr[aria-selected="true"]')).toMatchObject({
      background: "var(--desk-row-active-bg)",
      "box-shadow": "var(--desk-row-active-shadow)",
    });
  });

  it("only a table's column heads stay in sight; a row's name is read as text", () => {
    const sticky = rules.filter((r) => r.declarations.position === "sticky");
    expect(sticky.map((r) => r.selector)).toEqual([".desk-table-wrap .desk-table thead th"]);
    // Under a header that is see-through in a design system, the rows would show.
    expect(sticky[0]?.declarations.background).toContain("var(--desk-card)");
    const name = parseRules(read("components.css")).find(
      (r) => r.selector === '.desk-table th[scope="row"]',
    );
    expect(name?.declarations).toMatchObject({ color: "inherit", background: "transparent" });
  });

  it("the words of an error are the text's colour in every tone; the icon has the tone", () => {
    for (const selector of [
      ".desk-error",
      ".desk-error-panel",
      ".desk-error-title",
      ".desk-error-cause",
      ".desk-error-fix",
    ])
      expect(rule(selector).color, selector).toBe("var(--desk-text)");
    expect(rule(".desk-error-icon").color).toBe("var(--desk-danger-text)");
    for (const [tone, color] of [
      ["warning", "warning-text"],
      ["attention", "status-attention-text"],
    ]) {
      const icon = `:is(.desk-error-panel, .desk-error-page)[data-tone="${tone}"] > .desk-error-icon`;
      expect(rule(icon).color, tone).toBe(`var(--desk-${color})`);
      const panel = rule(`.desk-error-panel[data-tone="${tone}"]`);
      expect(panel.background, tone).toMatch(/-soft\)$/);
      expect(panel.color, `${tone} changes no word`).toBeUndefined();
    }
  });

  it("a soft surface comes only with words the theme gate reads on it", () => {
    const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    const gated = new Set(TEXT_PAIRS.map(([ink, , soft]) => `${ink} ${soft ?? ""}`));
    const soft = rules.filter((r) => /-soft\)$/.test(r.declarations.background ?? ""));
    expect(soft.length).toBeGreaterThan(5);
    for (const { selector, declarations } of soft) {
      const name = (value = "var(--desk-text)") => camel(/--desk-([\w-]+)/.exec(value)?.[1] ?? "");
      const pair = `${name(declarations.color)} ${name(declarations.background)}`;
      expect(gated, selector).toContain(pair);
    }
  });

  it("only a warning, a failure and what waits for the person colour a badge's surface", () => {
    for (const tone of ["success", "info"])
      expect(rule(`.desk-badge[data-tone="${tone}"]`), tone).toEqual({
        color: `var(--desk-${tone}-text)`,
      });
    for (const tone of ["warning", "danger", "attention"])
      expect(rule(`.desk-badge[data-tone="${tone}"]`).background, tone).toMatch(/-soft\)$/);
    // Every tone sets its own surface, whatever the design system makes of a badge.
    expect(rule(".desk-badge[data-tone]").background).toBe("transparent");
    // A stat's change has no colour until the page says it is good or bad.
    expect(rule(".desk-stat-delta").color).toBe("var(--desk-text-muted)");
  });

  it("code has one look, alone and under its name", () => {
    expect(rule(".desk-code")).toMatchObject({
      background: "var(--desk-code-surface)",
      color: "var(--desk-text)",
      "font-family": "var(--desk-font-mono)",
      "font-size": "var(--desk-text-xs)",
      "white-space": "pre",
      overflow: "auto",
      "user-select": "text",
    });
    // Under its name the frame holds still and the lines scroll, with the same room around them.
    expect(rule("figure.desk-code")).toEqual({ padding: "0", overflow: "hidden" });
    expect(rule(".desk-code > pre")).toMatchObject({
      padding: rule(".desk-code").padding,
      overflow: "auto",
    });
    for (const selector of [".desk-code.is-wrap", ".desk-code.is-wrap > pre"])
      expect(rule(selector), selector).toEqual({
        "white-space": "pre-wrap",
        "overflow-wrap": "anywhere",
      });
    // A long name is cut, so what can be done with the code stays in sight.
    expect(rule(".desk-code-name")).toMatchObject({
      flex: "1",
      "min-width": "0",
      "text-overflow": "ellipsis",
    });
  });

  it("long words stay inside their part, and a narrow window has the sidebar as a strip", () => {
    for (const selector of [
      ".desk-nav-item",
      ".desk-stat-label",
      ".desk-stat-value",
      ".desk-error-panel > *",
      ".desk-field-error",
      ".desk-error-details-body .desk-fact dd",
      ".desk-error-details-body > pre",
    ])
      expect(rule(selector)["overflow-wrap"], selector).toBe("anywhere");
    expect(rule(".desk-table-wrap").overflow).toBe("auto");
    const narrow = bare.slice(bare.indexOf("@media (max-width: 640px)"));
    expect(narrow).toMatch(/\.desk-columns \{\s*flex-direction: column;/);
    expect(narrow).toMatch(/\.desk-columns > \.desk-sidebar \{\s*flex-direction: row;/);
  });

  it("the guides' markup has every class there is, and none there is not", () => {
    const markup = [...GUIDES.matchAll(/^```html\n([\s\S]*?)^```/gm)].map((m) => m[1]).join("");
    const used = new Set(
      [...markup.matchAll(/class="([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" ")),
    );
    const named = (text: string) =>
      new Set([...text.matchAll(/\.((?:desk|is)-[\w-]+)/g)].map((m) => m[1] ?? ""));
    // `.desk-error` is the older box, and a dense table is said in words.
    const said = new Set(["desk-error", "is-dense"]);
    for (const name of named(bare)) if (!said.has(name)) expect(used, name).toContain(name);
    const sheets = ["components.css", "controls.css", "patterns.css", "answer.css"]
      .map(read)
      .join("\n");
    const kit = named(`${sheets} ${bare} .desk-numbers`);
    for (const name of [...used, ...named(GUIDES)]) expect(kit, name).toContain(name);
  });
});
