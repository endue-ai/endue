import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRules } from "./elements/test-css";

// The parts of an answer (ADR 0894, ADR 0895): one surface, wells without an edge, order by size,
// ink on one thing, native controls drawn over, and an edge back where colours are the person's own.
const SHEETS = ["answer.css", "answer-figures.css", "answer-controls.css"] as const;
const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
const css = SHEETS.map(read).join("\n");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = parseRules(css);
/** The declarations of the first rule with `selector` alone, or among a list: where there is room. */
const rule = (selector: string) =>
  rules.find((each) => each.selector.split(/,(?![^(]*\))/).some((one) => one.trim() === selector))
    ?.declarations ?? {};
/** The body of the at-rule `head` opens, in the sheet that has it. */
const inside = (sheet: string, head: string) => {
  const text = read(sheet).replace(/\/\*[\s\S]*?\*\//g, "");
  const at = text.indexOf(head);
  if (at < 0) throw new Error(`${sheet} has no ${head}`);
  let depth = 0;
  for (let i = text.indexOf("{", at); i < text.length; i += 1) {
    if (text[i] === "{") depth += 1;
    if (text[i] === "}") depth -= 1;
    if (depth === 0) return text.slice(text.indexOf("{", at) + 1, i);
  }
  throw new Error(`${head} is not closed`);
};

describe("the parts of an answer", () => {
  it("every value is a token: no colour, radius or text size of their own", () => {
    expect(bare).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(bare).not.toMatch(/\b(rgba?|hsla?|oklch)\(/i);
    for (const { selector, declarations } of rules)
      for (const property of ["font-size", "border-radius"]) {
        const value = declarations[property];
        if (value && value !== "inherit" && value !== "0")
          expect(value, `${selector} { ${property} }`).toMatch(/var\(--desk-/);
      }
  });

  it("a well and a control are the sunken surface with the card's corners and no edge", () => {
    for (const selector of [".desk-well", ".desk-control"]) {
      expect(rule(selector), selector).toMatchObject({
        padding: "var(--desk-card-padding)",
        "border-radius": "var(--desk-card-radius)",
        background: "var(--desk-muted)",
      });
      expect(rule(selector).border, selector).toBeUndefined();
    }
    // High contrast has one colour for both surfaces: there each takes an edge.
    const edged = rules.find((each) => each.selector.startsWith('[data-contrast="high"] :is('));
    expect(edged?.selector).toContain(
      ".desk-well, .desk-control, .desk-day-track, .desk-meter-track",
    );
    expect(edged?.declarations.outline).toBe("1px solid var(--desk-border)");
  });

  it("size gives the order: a lone number largest, a tile's under it, the lead over the text", () => {
    const size = (selector: string) => rule(selector)["font-size"];
    expect(size(".desk-number-value")).toBe("var(--desk-text-4xl)");
    expect(size(".desk-numbers .desk-number-value")).toBe("var(--desk-text-2xl)");
    expect(size(".desk-numbers[data-long] .desk-number-value")).toBe("var(--desk-text-xl)");
    expect(size('.desk-numbers[data-long="more"] .desk-number-value')).toBe("var(--desk-text-lg)");
    expect(size(".desk-lead")).toBe("var(--desk-text-xl)");
    // In a narrow place each is a size under, two in a row and an odd one over the whole of it.
    const narrow = inside("answer.css", "@container (max-width: 420px)");
    expect(narrow).toMatch(/^\s*\.desk-number-value \{\s*font-size: var\(--desk-text-3xl\);/);
    expect(narrow).toContain("grid-template-columns: 1fr 1fr;");
    expect(narrow).toMatch(/:last-child:nth-child\(odd\) \{\s*grid-column: 1 \/ -1;/);
    expect(rule(".desk-answer")["container-type"]).toBe("inline-size");
  });

  it("a table and a meter read the design system's own tokens, and so does the best's badge", () => {
    expect(rule(".desk-answer-table :is(th, td)")["border-bottom"]).toBe(
      "1px solid var(--desk-table-row-border)",
    );
    expect(rule(".desk-answer-table th").background).toBe("var(--desk-table-header-bg)");
    expect(rule(".desk-answer-table tbody tr:nth-child(even)").background).toBe(
      "var(--desk-table-stripe-bg)",
    );
    expect(rule(".desk-answer-table :is(th, td)[data-number]")["text-align"]).toBe("end");
    expect(rule(".desk-meter-track")).toMatchObject({
      height: "calc(var(--desk-progress-thickness) * 1.5)",
      "border-radius": "var(--desk-progress-radius)",
      // As a slider's track, so the whole is seen on a card and on a popover.
      background: "color-mix(in srgb, var(--desk-text) 16%, var(--desk-muted))",
    });
    expect(rule(".desk-option-best")["border-radius"]).toBe("var(--desk-badge-radius)");
  });

  it("a fill comes with the words on it, whatever the design system makes of a chip or a tab", () => {
    for (const [selector, background, color] of [
      [".desk-replies .desk-chip.desk-chip", "muted", "text"],
      [
        '.desk-answer-tabs [role="tab"][aria-selected="true"][aria-selected="true"]:not(:disabled)',
        "hover",
        "text",
      ],
      ['.desk-step[aria-current="step"] .desk-step-node', "text", "popover"],
      [".desk-option-best", "text", "popover"],
      [".desk-tick-row .desk-check:checked + .desk-tick", "check-accent", "primary-foreground"],
    ])
      expect(rule(selector ?? ""), selector).toMatchObject({
        background: `var(--desk-${background})`,
        color: `var(--desk-${color})`,
      });
  });

  it("long words stay inside their part: a lead, a number, a name, an option, a source", () => {
    for (const selector of [
      ".desk-lead",
      ".desk-number-value",
      ".desk-number-label",
      ".desk-option-title",
      ".desk-control-label",
      ".desk-meter-label",
      ".desk-step-title",
      ".desk-source",
    ])
      expect(rule(selector)["overflow-wrap"], selector).toBe("anywhere");
    for (const selector of [
      ".desk-answer",
      ".desk-number",
      ".desk-option",
      ".desk-option-title",
      ".desk-control",
      ".desk-control-label",
      ".desk-source",
    ])
      expect(rule(selector)["min-width"], selector).toBe("0");
    expect(rule(".desk-control-value").flex).toBe("none");
    expect(rule(".desk-options")["grid-template-columns"]).toBe(
      "repeat(auto-fit, minmax(min(calc(var(--desk-space-12) * 3), 100%), 1fr))",
    );
    expect(rule(".desk-answer-table")["overflow-x"]).toBe("auto");
  });

  it("a native control is under what is drawn: the check heard and unseen, the range's own keys", () => {
    expect(rule(".desk-tick-row .desk-check")).toMatchObject({
      position: "absolute",
      opacity: "0",
    });
    expect(rule(".desk-range").appearance).toBe("none");
    // The focus shows on what is drawn, since the native part is not seen.
    expect(rule(".desk-tick-row .desk-check:focus-visible + .desk-tick").outline).toContain(
      "var(--desk-ring)",
    );
    expect(rule(".desk-range:focus-visible::-webkit-slider-thumb").outline).toContain(
      "var(--desk-ring)",
    );
  });

  it("in forced colours the native controls show, and what is only a surface has an edge", () => {
    const controls = inside("answer-controls.css", "@media (forced-colors: active)");
    expect(controls).toMatch(/\.desk-range::-webkit-slider-thumb \{\s*appearance: auto;/);
    expect(controls).toMatch(/\.desk-check \{[^}]*opacity: 1;/);
    expect(controls).toMatch(/\.desk-tick \{\s*display: none;/);
    for (const sheet of SHEETS) {
      const forced = inside(sheet, "@media (forced-colors: active)");
      const colors = [...forced.matchAll(/(?:background: |solid )([^;]+);/g)].map((m) => m[1]);
      expect(colors.length, sheet).toBeGreaterThan(0);
      for (const color of colors)
        expect(["ButtonBorder", "CanvasText", "Highlight"]).toContain(color);
    }
  });

  it("the guide's markup has every class there is, and none there is not", () => {
    const guide = readFileSync(new URL("../../../docs/design/answers.md", import.meta.url), "utf8");
    const markup = [...guide.matchAll(/^```html\n([\s\S]*?)^```/gm)].map((m) => m[1]).join("");
    const used = new Set(
      [...markup.matchAll(/class="([^"]+)"/g)].flatMap((m) => (m[1] ?? "").split(" ")),
    );
    // The parts are written one by one; what goes around them all is said before the first.
    expect(guide).toContain('<main class="desk-answer">');
    used.add("desk-answer");
    const named = (text: string) =>
      new Set([...text.matchAll(/\.(desk-[\w-]+)/g)].map((m) => m[1] ?? ""));
    // What a part is made of is in its markup, so copying the markup is all it takes.
    for (const name of named(bare)) expect(used, name).toContain(name);
    // `.desk-steps` only holds a list and its buttons together.
    const kit = named(
      `${["components.css", "patterns.css"].map(read).join("\n")} ${bare} .desk-steps`,
    );
    for (const name of [...used, ...named(guide)]) expect(kit, name).toContain(name);
  });

  it("every move is over a motion token, which reduced motion makes nothing", () => {
    const moves = [...bare.matchAll(/transition: ([^;]+);/g)].map((m) => m[1] ?? "");
    expect(moves.length).toBeGreaterThan(5);
    for (const move of moves)
      for (const one of move.split(/,(?![^(]*\))/)) expect(one).toContain("var(--desk-motion-");
    // Nothing comes in on its own: a page that wants that says so itself.
    expect(bare).not.toContain("animation");
  });
});
