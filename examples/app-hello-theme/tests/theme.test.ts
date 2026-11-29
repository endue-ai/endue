// Run from the app folder with `endue app test .`.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type AppManifest,
  compileTheme,
  enduePalette,
  gate,
  type ThemePackage,
} from "@endue-ai/app-sdk/testing/theme";
import { describe, expect, it } from "vitest";

const folder = resolve(import.meta.dirname, "..");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(folder, "app.json")) as AppManifest;
const theme = (manifest.theme ?? {}) as ThemePackage;
const SCHEMES = ["light", "dark"] as const;
const MiB = 1024 * 1024;

describe(manifest.id, () => {
  it("is a theme with a licence, a light and a dark variant", () => {
    expect(manifest.kind).toBe("theme");
    expect(theme.license).toMatch(/\S/);
    for (const scheme of SCHEMES) expect(theme[scheme], scheme).toBeDefined();
  });

  it.each(SCHEMES)("compiles for %s and passes the gate with no fixes", (scheme) => {
    const compiled = compileTheme(theme, scheme);
    expect(compiled.hasScheme).toBe(true);
    const base = enduePalette(scheme);
    // What the desk does when it applies the theme: its values over the endue palette, gated.
    expect(gate({ ...base, ...compiled.tokens }, { fallback: base }).fixes).toEqual([]);
  });

  it("brings every font and image it names, 2 MiB each and 8 MiB together", () => {
    const paths = [
      ...(theme.type?.fonts ?? []).map((font) => font.src),
      ...SCHEMES.flatMap((scheme) => theme[scheme]?.backdrop?.image ?? []),
    ];
    let total = 0;
    for (const path of paths) {
      const file = join(folder, path);
      expect(existsSync(file), path).toBe(true);
      const size = statSync(file).size;
      expect(size, path).toBeLessThanOrEqual(2 * MiB);
      total += size;
    }
    expect(total).toBeLessThanOrEqual(8 * MiB);
  });
});
