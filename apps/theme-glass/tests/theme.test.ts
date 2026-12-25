import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest, ThemePackage } from "../../../packages/bridge/src/index";
import { resolveTheme } from "../../../packages/runtime/src/theme";
import { colors, paper } from "../../../packages/ui/src/index";
import {
  compileTheme,
  contrast,
  formatColor,
  gate,
  over,
  parseColor,
  type Rgba,
  toOklch,
} from "../../../packages/ui/src/theme/index";

// Glass: translucent panes over an aurora; 72% surfaces with blur, a gradient backdrop, round corners,
// strong shadows.
const ID = "endue.theme-glass";
const root = join(import.meta.dirname, "../../..");
const folder = join(root, "apps/theme-glass");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const manifest = () => readJson(join(folder, "app.json")) as AppManifest;
const theme = () => manifest().theme as ThemePackage;
const SCHEMES = ["light", "dark"] as const;
const SURFACES = ["background", "card", "muted", "popover", "hover"];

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

/** The shell's tokens (Eris's among them), as desk.shell contributes them. */
const shellTokens = () => {
  const shell = readJson(join(root, "apps/shell/app.json")) as AppManifest;
  return Object.keys(shell.contributes?.themes?.[0]?.tokens ?? {});
};
const rgba = (value: string | undefined): Rgba => parseColor(value ?? "") ?? [0, 0, 0, 1];
const ratio = (set: Record<string, string>, fg: string, bg: string, layer?: string) => {
  const color = (name: string) => {
    const parsed = set[name] === undefined ? undefined : parseColor(set[name]);
    if (!parsed) throw new Error(`${name} is not a colour: ${set[name]}`);
    return parsed;
  };
  return contrast(color(fg), layer ? over(color(layer), color(bg)) : color(bg));
};

const hue = (value: string | undefined) => toOklch(parseColor(value ?? "") ?? [0, 0, 0, 1])[2];

describe(ID, () => {
  it("is a valid theme app with a light and a dark variant and a licence", () => {
    const validate = manifestValidator();
    const m = manifest();
    expect(validate(m), JSON.stringify(validate.errors)).toBe(true);
    expect(m).toMatchObject({ id: ID, name: "Glass", kind: "theme" });
    expect(theme().light).toBeDefined();
    expect(theme().dark).toBeDefined();
    expect(theme().license).toBe("Apache-2.0");
  });

  describe.each(SCHEMES)("%s", (scheme) => {
    const tokens = () => compileTheme(theme(), scheme).tokens;

    it("sets every role colour, the shell's and Eris's tokens and the sixteen terminal colours", () => {
      const t = tokens();
      const names = [...Object.keys(colors), ...shellTokens()];
      expect(names.filter((n) => n.startsWith("eris")).length).toBeGreaterThanOrEqual(11);
      for (const name of names) expect(t[name], name).toBeDefined();
      const ansi = theme()[scheme]?.terminal?.ansi ?? [];
      expect(ansi).toHaveLength(16);
      expect(ansi.map((_, i) => t[`ansi${i}`])).toEqual(ansi);
    });

    it("passes the theme gate with no fixes", () => {
      expect(gate(tokens()).fixes).toEqual([]);
    });

    it("reaches 7:1 for key text on every surface in its derived high contrast", () => {
      const strong = gate(tokens(), { high: true }).tokens;
      for (const surface of SURFACES)
        for (const ink of ["text", "textMuted", "primaryText"])
          expect(ratio(strong, ink, surface), `${ink} on ${surface}`).toBeGreaterThanOrEqual(7);
      expect(ratio(strong, "primaryForeground", "primary")).toBeGreaterThanOrEqual(7);
    });

    it("keeps the shell's own pairs readable", () => {
      const t = tokens();
      expect(ratio(t, "secondaryForeground", "secondary")).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t, "accent", "card")).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t, "statusAttentionText", "card")).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t, "statusAttentionText", "card", "statusAttentionSoft")).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(ratio(t, "text", "card", "statusAttentionSoft")).toBeGreaterThanOrEqual(4.5);
      const outline = t.dotOutline === "transparent" ? 0 : ratio(t, "dotOutline", "card");
      for (const dot of [
        "successFill",
        "infoFill",
        "warningFill",
        "statusActive",
        "statusAttention",
      ])
        expect(Math.max(ratio(t, dot, "card"), outline), dot).toBeGreaterThanOrEqual(3);
    });

    it("answers the new roles: attention apart from danger, and keeps Ink's paper", () => {
      const variant = theme()[scheme];
      for (const name of ["statusAttention", "statusAttentionSoft", "statusAttentionText"])
        expect(variant?.colors?.[name], name).toBeDefined();
      // Needs the person is a status of its own, never a failure: its hue stands apart from danger's.
      const apart = Math.abs(hue(variant?.colors?.statusAttention) - hue(variant?.colors?.danger));
      expect(Math.min(apart, 360 - apart)).toBeGreaterThanOrEqual(12);
      // No paper of its own: documents sit on Ink's, and every pair still passes over it.
      expect(variant?.paper).toBeUndefined();
      const t = { ...paper, ...tokens() };
      expect(t.paper).toBe(paper.paper);
      expect(gate(t).fixes).toEqual([]);
    });

    it("carries the feeling: blurred 72% panes with strong shadows over an aurora, still readable", () => {
      const variant = theme()[scheme];
      expect(variant?.material).toMatchObject({ opacity: 0.72, shadow: "strong" });
      expect(variant?.material?.blur).toBeGreaterThanOrEqual(16);
      const stops = variant?.backdrop?.gradient ?? [];
      expect(stops.length).toBeGreaterThanOrEqual(3);
      // A pane is the card at 72% over the backdrop: its text must read over every stop.
      const t = tokens();
      const [r, g, b] = rgba(t.card);
      for (const stop of stops) {
        const pane = over([r, g, b, 0.72], rgba(stop));
        for (const ink of ["text", "textMuted"])
          expect(contrast(rgba(t[ink]), pane), `${ink} over ${stop}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it("on the desk, shows nothing of a window under one: its windows are opaque, unblurred", () => {
      const glass = { id: ID, name: "Glass", theme: theme(), url: (path: string) => path };
      const settings = { scheme, contrast: "normal", motion: "full", active: ID } as const;
      const media = { dark: false, highContrast: false, reducedMotion: false };
      const desk = resolveTheme([], settings, media, [glass]).tokens;
      const t = tokens();
      expect(desk.surface).toBe(
        formatColor(over([...rgba(t.card).slice(0, 3), 0.72] as Rgba, rgba(t.background))),
      );
      expect(rgba(desk.surface)[3]).toBe(1);
      expect(desk.surfaceFilter).toBeUndefined();
    });
  });

  it("sets round corners and the system's type", () => {
    const t = theme();
    expect(t.shape?.radius).toBe("round");
    expect(t.type?.sans).toMatch(/system-ui, sans-serif$/);
  });

  it("brings no files: system fonts and a gradient backdrop, within the asset limits by having none", () => {
    const t = theme();
    expect(t.type?.fonts ?? []).toEqual([]);
    for (const scheme of SCHEMES) expect(t[scheme]?.backdrop?.image, scheme).toBeUndefined();
    expect(readdirSync(folder).sort()).toEqual(["README.md", "app.json", "tests"]);
  });
});
