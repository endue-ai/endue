import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cssVariables, tokensCss } from "./index";
import { joinSheets } from "./sheets";

const sheet = (name: string) => {
  const path = new URL(`./${name}`, import.meta.url);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
};

describe("the shared design system", () => {
  it("gives shell and app pages the same semantic colors and scale", () => {
    const variables = cssVariables();
    expect(variables).toMatchObject({
      // endue.ai/design's Stone: the fill is ink (paper in the dark), and the star has the colour.
      "--desk-primary": "#f3f1ec",
      "--desk-primary-foreground": "#1c1a17",
      "--desk-ring": "#f3f1ec",
      "--desk-star": "#b6a3f5",
      "--desk-text-sm": "14px",
      "--desk-space-3": "12px",
      "--desk-control-sm": "32px",
      "--desk-motion-fast": "150ms",
    });
    expect(sheet("tokens.css")).toBe(tokensCss());
  });

  it("provides shared toolbar, empty and actionable error page patterns", () => {
    const css = joinSheets(sheet);
    for (const name of ["desk-bar", "desk-bar-title", "desk-pane", "desk-empty", "desk-error"])
      expect(css).toContain(`.${name}`);
    // endue.ai/design's patterns: header, list, callout, chips, keycap, dot, star, loading.
    for (const name of [
      "desk-header",
      "desk-list-row",
      "desk-callout",
      "desk-chip",
      "desk-kbd",
      "desk-dot",
      "desk-star",
      "desk-skeleton",
      "desk-thread",
      "desk-bubble",
      "desk-work",
      "desk-composer",
      "desk-spinner",
    ])
      expect(css).toContain(`.${name}`);
    // The star's colour is the star's alone: no other rule of the sheets reads it.
    expect(css.match(/var\(--desk-star\)/g)).toHaveLength(1);
    expect(css).toContain("var(--desk-danger-text)");
    expect(css).toContain("var(--desk-danger-soft)");
    expect(css).toContain(":focus-visible");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    // A token read with no fallback is the package's own; what only a theme app brings has one.
    for (const match of css.matchAll(/var\((--desk-[a-z0-9-]+)\)/g))
      expect(cssVariables()).toHaveProperty(match[1] ?? "");
  });

  it("draws forced colours last, inside their query alone and in system colours alone", () => {
    const source = sheet("forced-colors.css").trimEnd();
    expect(source).not.toBe("");
    expect(joinSheets(sheet).trimEnd().endsWith(source)).toBe(true);
    const css = source.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    // One block from the first character to the last: the normal look reads none of it.
    let depth = 0;
    const outside = [...css].filter((char) => {
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      return depth === 0;
    });
    expect(outside.join("")).toBe("@media (forced-colors: active) }");
    // A theme's colour would be dropped, so a token here is a length, and a colour is the system's.
    for (const match of css.matchAll(/var\((--desk-[a-z0-9-]+)/g))
      expect(match[1]).toMatch(/^--desk-(space-\d|(tab|button|field)-padding-x)$/);
    const colors = [...css.matchAll(/(?:background: |(?:solid|dashed) )([^;]+);/g)].map(
      (m) => m[1],
    );
    expect(colors.length).toBeGreaterThan(8);
    const system = ["ButtonBorder", "ButtonText", "Canvas", "CanvasText", "Highlight"];
    for (const color of colors) expect([...system, "HighlightText"]).toContain(color);
  });
});
