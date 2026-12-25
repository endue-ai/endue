import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest, ThemePackage } from "../../../packages/bridge/src/index";
import type { PolicySet } from "../../../packages/runtime/src/policy";
import { resolveTheme, type ThemeSettings } from "../../../packages/runtime/src/theme";
import { compileTheme, parseColor, RADIUS } from "../../../packages/ui/src/theme/index";

// Pebble: the desk's own colours with round corners and wider, lighter shadows, and nothing else
// (issue 1796). A window's corners, a popover's and the floating bars' follow the shape's tokens.
const ID = "endue.theme-pebble";
const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/theme-pebble");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = () => readJson(join(folder, "app.json")) as AppManifest;
const theme = () => manifest().theme as ThemePackage;
const SCHEMES = ["light", "dark"] as const;
const SHADOWS = ["shadowSm", "shadowMd", "shadowLg"] as const;
const SHAPE = ["radiusSm", "radiusMd", "radiusLg", "radiusXl"];
const SURFACES = ["background", "card", "muted", "popover", "hover"];
const KEY_TEXT = ["text", "textMuted", "primaryText"];
/** The names of the tokens that differ between two sets, sorted. */
const changedBetween = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys({ ...a, ...b })
    .filter((name) => a[name] !== b[name])
    .sort();

function manifestValidator() {
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: false });
  for (const spec of ["app/v0", "item/v0", "view/v0", "connector/v0"]) {
    const dir = join(root, "specs", spec);
    for (const name of readdirSync(dir)
      .filter((n) => n.endsWith(".schema.json"))
      .sort())
      ajv.addSchema(readJson(join(dir, name)) as object);
  }
  const validate = ajv.getSchema("https://endue.ai/specs/app/v0/app.schema.json");
  if (!validate) throw new Error("cannot compile app.schema.json");
  return validate;
}

/** The desk's own look: what desk.theme and desk.shell contribute, as the policy holds it. */
const deskThemes = (): PolicySet["themes"] =>
  ["theme", "shell"].flatMap((app) => {
    const m = readJson(join(root, "apps", app, "app.json")) as AppManifest;
    return (m.contributes?.themes ?? []).map((t) => ({ ...t, owner: m.id }));
  });
const MEDIA = { dark: false, highContrast: false, reducedMotion: false };
/** The desk's tokens with the theme named in force, or with the desk's own. */
const onDesk = (scheme: "light" | "dark", contrast: "normal" | "high", active?: string) => {
  const settings: ThemeSettings = {
    scheme,
    contrast,
    motion: "full",
    ...(active ? { active } : {}),
  };
  const pebble = { id: ID, name: "Pebble", theme: theme(), url: (path: string) => path };
  return resolveTheme(deskThemes(), settings, MEDIA, [pebble]);
};

/** A shadow as the compositor reads one (`desk-compositor` `theme/css.rs`): `x y blur colour`. */
function shadow(value: string | undefined) {
  const m = /^(0|-?\d+px) (0|-?\d+px) (\d+px) (rgba\([^)]+\))$/.exec(value ?? "");
  if (!m) throw new Error(`not a shadow the compositor reads: ${value}`);
  const colour = parseColor(m[4] ?? "");
  if (!colour) throw new Error(`not a colour: ${m[4]}`);
  return {
    y: Number.parseInt(m[2] ?? "", 10),
    blur: Number.parseInt(m[3] ?? "", 10),
    alpha: colour[3],
  };
}

describe(ID, () => {
  it("is a valid theme app with a licence and a preview", () => {
    const validate = manifestValidator();
    const m = manifest();
    expect(validate(m), JSON.stringify(validate.errors)).toBe(true);
    expect(m).toMatchObject({ id: ID, name: "Pebble", kind: "theme" });
    expect(theme().license).toBe("Apache-2.0");
    expect(theme().origin?.base).toBe("desk.theme");
    // A gallery card shows these: the theme has no palette of its own to pick them from.
    const preview = theme().preview ?? [];
    expect(preview.length).toBeGreaterThanOrEqual(4);
    for (const colour of preview) expect(parseColor(colour), colour).toBeDefined();
  });

  it("names the round shape and nothing else of the shared layers", () => {
    const t = theme();
    expect(t.shape).toEqual({ radius: "round" });
    expect(t.type).toBeUndefined();
    expect(t.motion).toBeUndefined();
  });

  describe.each(SCHEMES)("%s", (scheme) => {
    it("sets three shadows the compositor reads, and no colour, material, backdrop or paper", () => {
      const variant = theme()[scheme];
      expect(Object.keys(variant ?? {}).sort()).toEqual(["colors", "contrast"]);
      expect(Object.keys(variant?.colors ?? {}).sort()).toEqual([...SHADOWS].sort());
      for (const name of SHADOWS) shadow(variant?.colors?.[name]);
      expect(Object.keys(compileTheme(theme(), scheme).tokens).sort()).toEqual(
        [...SHADOWS, ...SHAPE].sort(),
      );
    });

    it("carries the desk's own high contrast, token for token", () => {
      // A theme with a scheme brings its own high contrast (`resolveTheme`): this one brings the
      // desk's, so a change of the desk's palette must be made here too.
      const desks = deskThemes().find((t) => t.scheme === scheme && t.contrast === "high");
      expect(desks?.owner).toBe("desk.theme");
      expect(theme()[scheme]?.contrast).toEqual(desks?.tokens);
    });

    it("casts wider and lighter shadows than the desk's own, growing from small to large", () => {
      const own = onDesk(scheme, "normal").tokens;
      const mine = onDesk(scheme, "normal", ID).tokens;
      for (const name of SHADOWS) {
        const [cast, desks] = [shadow(mine[name]), shadow(own[name])];
        expect(cast.blur, `${name} blur`).toBeGreaterThan(desks.blur);
        expect(cast.alpha, `${name} alpha`).toBeLessThan(desks.alpha);
        expect(cast.alpha, `${name} shows`).toBeGreaterThan(0);
      }
      const [sm, md, lg] = SHADOWS.map((name) => shadow(mine[name]));
      expect((sm?.blur ?? 0) < (md?.blur ?? 0) && (md?.blur ?? 0) < (lg?.blur ?? 0)).toBe(true);
      expect((sm?.y ?? 0) < (md?.y ?? 0) && (md?.y ?? 0) < (lg?.y ?? 0)).toBe(true);
    });

    it("keeps every other token the desk's own", () => {
      const own = onDesk(scheme, "normal");
      const mine = onDesk(scheme, "normal", ID);
      expect(mine.active).toBe(ID);
      // Nothing of the desk's palette needed a fix under it.
      expect(mine.fixes).toEqual([]);
      expect(changedBetween(own.tokens, mine.tokens)).toEqual([...SHADOWS, ...SHAPE].sort());
    });

    it("in high contrast keeps the desk's surfaces and text, and changes only what the gate fixes", () => {
      const own = onDesk(scheme, "high");
      const mine = onDesk(scheme, "high", ID);
      expect(mine.contrast).toBe("high");
      for (const name of [...SURFACES, ...KEY_TEXT, "border", "ring", "primary"])
        expect(mine.tokens[name], name).toBe(own.tokens[name]);
      // The gate checks this theme as it does every other: a mark it moves to its ratio is the
      // only colour that differs from the desk's own high contrast.
      const fixed = mine.fixes.map((fix) => fix.token);
      const allowed = new Set<string>([...SHADOWS, ...SHAPE, ...fixed]);
      expect(changedBetween(own.tokens, mine.tokens).filter((name) => !allowed.has(name))).toEqual(
        [],
      );
      for (const name of fixed) expect([...SURFACES, ...KEY_TEXT], name).not.toContain(name);
    });

    it("rounds a window's corners to 18 px and a popover's to 12 px", () => {
      const mine = onDesk(scheme, "normal", ID).tokens;
      expect(mine.radiusLg).toBe("18px");
      expect(mine.radiusMd).toBe("12px");
      expect(SHAPE.map((name) => mine[name])).toEqual(SHAPE.map((name) => RADIUS.round[name]));
    });
  });

  it("is not in force until it is named: the desk's own look does not change", () => {
    for (const scheme of SCHEMES) {
      const own = onDesk(scheme, "normal");
      expect(own.active).toBeUndefined();
      expect(own.tokens.radiusLg).toBe("12px");
      // A name the desk does not hold leaves the desk's own look too.
      const settings: ThemeSettings = {
        scheme,
        contrast: "normal",
        motion: "full",
        active: "endue.theme-gone",
      };
      expect(resolveTheme(deskThemes(), settings, MEDIA, []).tokens).toEqual(own.tokens);
    }
  });

  it("brings no files", () => {
    expect(theme().type?.fonts ?? []).toEqual([]);
    for (const scheme of SCHEMES) expect(theme()[scheme]?.backdrop, scheme).toBeUndefined();
    expect(readdirSync(folder).sort()).toEqual(["README.md", "app.json", "tests"]);
  });
});
