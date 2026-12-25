import { describe, expect, it } from "vitest";
import {
  appMarks,
  colors,
  components,
  cssVariables,
  layers,
  material,
  paper,
  propertyOf,
  scale,
  terminal,
  tokens,
} from "./index";

const HEX = /^#[0-9a-f]{6}$/;
const RGBA = /^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, 0(\.\d+)?\)$/;
const SHADOW = /^0 \d+px \d+px rgba\(0, 0, 0, 0\.\d+\)$/;

describe("design tokens", () => {
  it("are the scale, the role colours, the paper, the app marks, the material, the terminal and the component tokens, under distinct names (and the layers' names are their own)", () => {
    expect(tokens).toEqual({
      ...scale,
      ...colors,
      ...paper,
      ...appMarks,
      ...material,
      ...terminal,
      ...components,
    });
    const groups = [scale, colors, paper, appMarks, material, layers, terminal, components].map(
      (group) => Object.keys(group),
    );
    const all = groups.flat();
    expect(new Set(all).size).toBe(all.length);
  });

  it("stack the layers low to high, each its own number (DS-10)", () => {
    const values = Object.values(layers).map(Number);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(new Set(values).size).toBe(values.length);
    expect(propertyOf("zModalScrim")).toBe("--desk-z-modal-scrim");
  });

  it("keep today's look in the material and give the terminal sixteen colours", () => {
    expect(material).toEqual({
      surfaceOpacity: "1",
      blur: "0px",
      noise: "0",
      borderWidth: "1px",
      backdrop: "none",
      backdropSize: "cover",
      backdropRepeat: "no-repeat",
    });
    expect(Object.keys(terminal)).toEqual(Array.from({ length: 16 }, (_, i) => `ansi${i}`));
    for (const value of Object.values(terminal)) expect(value).toMatch(HEX);
    expect(propertyOf("ansi10")).toBe("--desk-ansi-10");
  });

  it("keep the design's dark values (Stone) for the surfaces, text, the fill and the star", () => {
    expect(colors).toMatchObject({
      background: "#141311",
      card: "#1d1c19",
      border: "#32302b",
      text: "#f3f1ec",
      textMuted: "#b3afa5",
      // The fill is ink (paper in the dark); the one colour is the star's.
      primary: "#f3f1ec",
      primaryForeground: "#1c1a17",
      ring: "#f3f1ec",
      star: "#b6a3f5",
    });
    // Selection is a surface, never the fill: the soft brand surface is the hover surface.
    expect(colors.primarySoft).toBe(colors.hover);
    // The old name of the brand fill stays an alias until apps have moved (docs/design-system.md).
    expect(colors.accent).toBe(colors.primary);
  });

  it("give every status a fill, an ink, a text, a soft surface and a border", () => {
    for (const status of ["success", "warning", "danger", "info"]) {
      const record = colors as Record<string, string>;
      expect(record[status]).toMatch(HEX);
      expect(record[`${status}Foreground`]).toMatch(HEX);
      expect(record[`${status}Text`]).toMatch(HEX);
      expect(record[`${status}Soft`]).toMatch(RGBA);
      expect(record[`${status}Border`]).toMatch(RGBA);
    }
  });

  it("hold colours, shadows and sizes only", () => {
    for (const [name, value] of Object.entries(colors)) {
      const kind = name.startsWith("shadow") ? SHADOW : HEX.test(value) ? HEX : RGBA;
      expect(value, name).toMatch(kind);
    }
    for (const [name, value] of Object.entries(scale)) {
      if (name.startsWith("font")) expect(value, name).toContain(",");
      else if (name === "tracking") expect(value).toBe("0em");
      else if (name === "easing") expect(value).toMatch(/^cubic-bezier\(/);
      else expect(value, name).toMatch(/^\d+(px|ms)$/);
    }
  });

  it("become --desk-* custom properties, digits hyphenated like the words", () => {
    expect(propertyOf("textMuted")).toBe("--desk-text-muted");
    expect(propertyOf("text2xs")).toBe("--desk-text-2xs");
    expect(propertyOf("text2xl")).toBe("--desk-text-2xl");
    expect(propertyOf("chart1")).toBe("--desk-chart-1");
    expect(propertyOf("space16")).toBe("--desk-space-16");
    expect(propertyOf("primaryForeground")).toBe("--desk-primary-foreground");
    const variables = cssVariables();
    for (const name of Object.keys(tokens)) expect(variables).toHaveProperty(propertyOf(name));
    expect(variables["--desk-background"]).toBe("#141311");
    expect(variables["--desk-text-sm"]).toBe("14px");
    expect(cssVariables({ paper: "#fdfcf8" })).toEqual({ "--desk-paper": "#fdfcf8" });
  });

  it("preserves numeric token names existing apps already read", () => {
    expect(cssVariables({ lane1: "#abcdef" })).toEqual({
      "--desk-lane-1": "#abcdef",
      "--desk-lane1": "#abcdef",
    });
    expect(cssVariables()["--desk-space3"]).toBe(cssVariables()["--desk-space-3"]);
  });
});
