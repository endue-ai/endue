import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseRules } from "./elements/test-css";
import { BASE_SHEETS } from "./sheets";

// A page two people use together (ADR 0964): the sheet and its guide.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const css = read("./together.css").replace(/\/\*[\s\S]*?\*\//g, "");
const GUIDE = read("../../../docs/design/together.md");
const [wide = "", less = ""] = css.split("@media (prefers-reduced-motion: reduce)");
const named = (text: string) =>
  new Set([...text.matchAll(/\.((?:desk|is)-[a-z-]+)/g)].map((found) => found[1] ?? ""));

it("the light is over in 1.4 seconds, and starts from her gold", () => {
  const rules = parseRules(wide.slice(0, wide.indexOf("@keyframes")));
  const lit = rules.find(({ selector }) => selector === ".desk-lit")?.declarations;
  expect(lit?.animation).toBe("desk-lit calc(var(--desk-motion-slow) * 3.5) linear");
  expect(read("./tokens.css")).toContain("--desk-motion-slow: 400ms;");
  expect(wide).toMatch(
    /@keyframes desk-lit \{\s*from \{\s*background-color: color-mix\(in srgb, var\(--desk-eris/,
  );
  // It ends on what the row is by itself, whatever that is.
  expect(wide).not.toMatch(/\bto \{/);
});

it("less movement keeps the light and drops the way in", () => {
  expect(less).toContain("animation: desk-lit calc(var(--desk-motion-slow) * 3.5) linear");
  expect(less).not.toContain("desk-lit-in");
});

it("a long name ends in an ellipsis and leaves the row its words", () => {
  const by = parseRules(wide).find(({ selector }) => selector === ".desk-by")?.declarations;
  expect(by).toMatchObject({ "text-overflow": "ellipsis", "white-space": "nowrap" });
  expect(by?.["max-width"]).toMatch(/ch$/);
});

it("the guide and the sheet have the same classes, and a page gets them with base.css", () => {
  expect(BASE_SHEETS).toContain("together.css");
  const said = named(GUIDE);
  for (const name of named(css)) expect(said, name).toContain(name);
  const html = /```html\n([\s\S]*?)```/.exec(GUIDE)?.[1] ?? "";
  for (const name of ["desk-together", "desk-by", "desk-lit"]) expect(html).toContain(name);
});
