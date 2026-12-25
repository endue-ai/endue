import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lintApp } from "../../../scripts/ui-lint.mjs";

const read = (path: string) => readFileSync(join(import.meta.dirname, "../../..", path), "utf8");

/** The declarations of the rules whose selector list holds `selector`, later rules winning. */
function declarations(css: string, selector: string) {
  const out: Record<string, string> = {};
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, selectors = "", body = ""] of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (selectors.split(",").some((s) => s.trim() === selector))
      for (const [, name = "", value = ""] of body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g))
        out[name] = value.trim();
  return out;
}

describe("the theme", () => {
  it("reads every colour, font, size, radius and duration from the theme", () => {
    expect(lintApp("docker")).toEqual([]);
  });

  it("toolbar controls use the small control height", () => {
    const html = read("apps/docker/ui/index.html");
    const toolbar = /<form id="toolbar"[\s\S]*?<\/form>/.exec(html)?.[0] ?? "";
    const kit = read("packages/ui/src/components.css");
    const tokens = read("packages/ui/src/tokens.css");
    const page = read("apps/docker/ui/style.css");
    /** A custom property as the toolbar sees it: the page's toolbar rule, else the default sheet. */
    const resolve = (value: string): string => {
      const name = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
      if (!name || /^--desk-control-/.test(name)) return name ?? value;
      const own = declarations(page, ".toolbar")[name];
      const fallback = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1];
      return resolve((own ?? fallback ?? value).trim());
    };
    // Each control, the kit class that sizes it, and the property that sets its height.
    for (const [id, kitClass, property] of [
      ["search", ".desk-field", "min-height"],
      ["sort", ".desk-field", "min-height"],
      ["sort-dir", ".desk-icon-btn", "height"],
    ] as const) {
      expect(toolbar, id).toMatch(new RegExp(`id="${id}"[^>]*class="[^"]*${kitClass.slice(1)}`));
      const own = declarations(kit, kitClass)[property] ?? "";
      expect(resolve(own), id).toBe("--desk-control-sm");
    }
    // The filters are tabs, already the small control.
    expect(resolve("var(--desk-tab-height)")).toBe("--desk-control-sm");
  });
});
