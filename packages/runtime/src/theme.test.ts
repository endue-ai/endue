import type { Language } from "@endue-ai/bridge";
import { appMarks, tokens } from "@endue-ai/ui";
import { parseColor } from "@endue-ai/ui/theme";
import { describe, expect, it } from "vitest";
import { type InstalledTheme, resolveTheme } from "./theme";

const theme = (
  id: string,
  scheme: "light" | "dark",
  values: Record<string, string>,
  contrast?: "normal" | "high",
) => ({
  id,
  name: id,
  scheme,
  tokens: values,
  owner: id.split(".").slice(0, 2).join("."),
  ...(contrast ? { contrast } : {}),
});

const themes = [
  theme("desk.theme.dark", "dark", { background: "#141416", success: "#5dbe5f" }),
  theme("desk.theme.light", "light", { background: "#faf9fc", text: "#1e1833" }),
  theme("desk.theme.light-contrast", "light", { text: "#000000" }, "high"),
  theme("example.paper.light", "light", { background: "#fdfcf8" }),
];
const os = { dark: false, highContrast: false, reducedMotion: false };

describe("the font of the desk's language (ADR 0458)", () => {
  const fonts = (language?: Language, themes: Parameters<typeof resolveTheme>[0] = []) =>
    resolveTheme(
      themes,
      { scheme: "dark", contrast: "normal", motion: "full" },
      os,
      undefined,
      undefined,
      language,
    ).variables["--desk-font-sans"] ?? "";

  it("goes ahead of the Korean fonts: Han characters drawn its way, a letter's accents its own", () => {
    for (const [language, own] of [
      ["ja", "Hiragino Sans"],
      ["zh", "PingFang SC"],
      ["fr", "BlinkMacSystemFont"],
      ["de", "BlinkMacSystemFont"],
    ] as const) {
      const stack = fonts(language);
      expect(stack.indexOf(own)).toBeGreaterThan(stack.indexOf("Inter"));
      for (const korean of ["Apple SD Gothic Neo", "Noto Sans KR"])
        expect(stack.indexOf(own), korean).toBeLessThan(stack.indexOf(korean));
    }
  });

  it("English and Korean keep the stack, and so does a theme with no Korean font", () => {
    for (const language of [undefined, "en", "ko"] as const)
      expect(fonts(language)).toBe(tokens.fontSans);
    const serif = [theme("example.serif.dark", "dark", { fontSans: "Literata, serif" })];
    expect(fonts("ja", serif)).toBe("Literata, serif");
  });
});

describe("the colours of the apps' marks (ADR 0944)", () => {
  const settings = { scheme: "dark", contrast: "normal", motion: "full" } as const;
  const marks = (state: ReturnType<typeof resolveTheme>) =>
    Object.fromEntries(Object.keys(appMarks).map((name) => [name, state.tokens[name]]));

  it("are the kit's, the same in a dark, a light and an installed theme", () => {
    for (const chosen of [
      settings,
      { ...settings, scheme: "light" } as const,
      { ...settings, appColors: true, active: "example.paper" },
    ])
      expect(marks(resolveTheme(themes, chosen, os))).toEqual(appMarks);
  });

  it("give way to the plain tile when the person turns them off, or asks for high contrast", () => {
    for (const chosen of [
      { ...settings, appColors: false },
      { ...settings, contrast: "high" } as const,
      { ...settings, scheme: "light", contrast: "high", appColors: true } as const,
    ]) {
      const state = resolveTheme(themes, chosen, os);
      const { appGlyph, appEdge, ...hues } = marks(state);
      expect(new Set(Object.values(hues))).toEqual(new Set([state.tokens.muted]));
      expect([appGlyph, appEdge]).toEqual([state.tokens.text, state.tokens.border]);
      expect(state.variables["--desk-app-blue"]).toBe(state.variables["--desk-muted"]);
    }
  });
});

describe("resolveTheme", () => {
  it("provides light and high contrast colors without a theme app", () => {
    const light = resolveTheme([], { scheme: "light", contrast: "normal", motion: "full" }, os);
    // Ink, endue.ai/design's light theme: a page just below white under white cards, neutral ink,
    // and the fill is the ink.
    expect(light.tokens.background).toBe("#fefdfb");
    expect(light.tokens.text).toBe("#18171a");
    expect(light.tokens.popover).toBe("#ffffff");
    expect(light.tokens.primaryText).toBe("#18171a");
    expect(light.tokens.star).toBe("#7a6bed");
    expect(light.tokens.dangerForeground).toBe("#ffffff");
    const high = resolveTheme([], { scheme: "light", contrast: "high", motion: "reduce" }, os);
    expect(high.tokens.text).toBe("#000000");
    expect(high.reducedMotion).toBe(true);
    expect(high.tokens.ring).toBe("#000000");
    expect(high.tokens.primaryForeground).toBe("#ffffff");
    expect(high.tokens.motionTheme).toBe("0ms");
  });
  it("keeps the built-in tokens when no theme is contributed", () => {
    const state = resolveTheme([], { scheme: "dark", contrast: "normal", motion: "full" }, os);
    expect(state.tokens).toEqual(tokens);
    expect(state.themes).toEqual([]);
  });

  it("layers the themes of the scheme, later over earlier", () => {
    const state = resolveTheme(themes, { scheme: "light", contrast: "normal", motion: "full" }, os);
    expect(state.themes).toEqual(["desk.theme.light", "example.paper.light"]);
    expect(state.tokens.background).toBe("#fdfcf8");
    expect(state.tokens.text).toBe("#1e1833");
    expect(state.variables["--desk-background"]).toBe("#fdfcf8");
  });

  it("puts high-contrast themes over the normal ones when contrast is high", () => {
    const state = resolveTheme(themes, { scheme: "light", contrast: "high", motion: "full" }, os);
    expect(state.themes.at(-1)).toBe("desk.theme.light-contrast");
    expect(state.tokens.text).toBe("#000000");
  });

  it("zeroes the motion tokens under reduced motion, and only then", () => {
    const still = resolveTheme(
      themes,
      { scheme: "dark", contrast: "normal", motion: "reduce" },
      os,
    );
    expect(still.reducedMotion).toBe(true);
    expect(still.tokens.motionFast).toBe("0ms");
    expect(still.variables["--desk-motion-theme"]).toBe("0ms");
    const moving = resolveTheme(themes, { scheme: "dark", contrast: "normal", motion: "full" }, os);
    expect(moving.tokens.motionFast).toBe(tokens.motionFast);
  });

  it("carries the scale to every frame beside the colours", () => {
    const state = resolveTheme(themes, { scheme: "light", contrast: "normal", motion: "full" }, os);
    expect(state.variables["--desk-text-sm"]).toBe("14px");
    expect(state.variables["--desk-space-2"]).toBe("8px");
    expect(state.variables["--desk-radius-md"]).toBe("8px");
  });

  it("follows the system for scheme, contrast and motion when asked", () => {
    const system = { scheme: "system", contrast: "system", motion: "system" } as const;
    const night = resolveTheme(themes, system, {
      dark: true,
      highContrast: true,
      reducedMotion: true,
    });
    expect([night.scheme, night.contrast, night.reducedMotion]).toEqual(["dark", "high", true]);
    const day = resolveTheme(themes, system, os);
    expect([day.scheme, day.contrast, day.reducedMotion]).toEqual(["light", "normal", false]);
  });
  it("shares typography, spacing and motion with every themed surface", () => {
    const state = resolveTheme([], { scheme: "dark", contrast: "normal", motion: "reduce" }, os);
    expect(state.variables["--desk-font-sans"]).toContain("Inter");
    expect(state.variables["--desk-space-3"]).toBe("12px");
    for (const name of ["fast", "base", "slow", "theme"])
      expect(state.variables[`--desk-motion-${name}`]).toBe("0ms");
  });

  it("keeps legacy accent themes effective on semantic controls", () => {
    const state = resolveTheme(
      [theme("custom.legacy.dark", "dark", { accent: "#abcdef" })],
      { scheme: "dark", contrast: "normal", motion: "full" },
      os,
    );
    for (const name of ["primary", "primaryText", "primaryHover", "ring"])
      expect(state.tokens[name]).toBe("#abcdef");
    expect(state.tokens.primaryForeground).toBe(state.tokens.background);
  });

  it("keeps explicitly contributed semantic roles and updates legacy consumers", () => {
    const state = resolveTheme(
      [
        theme("custom.modern.dark", "dark", {
          primary: "#abcdef",
          primaryText: "#fedcba",
          ring: "#ffffff",
        }),
      ],
      { scheme: "dark", contrast: "normal", motion: "full" },
      os,
    );
    expect(state.tokens.accent).toBe("#abcdef");
    expect(state.tokens.primaryText).toBe("#fedcba");
    expect(state.tokens.ring).toBe("#ffffff");
  });
});

describe("the active theme (desk.theme.active)", () => {
  const url = (path: string) => `desk-app-surface://localhost/example.ember/${path}?v=2`;
  const ember: InstalledTheme = {
    id: "example.ember",
    name: "Ember",
    url,
    theme: {
      type: {
        sans: '"Ember Sans", sans-serif',
        fonts: [{ family: "Ember Sans", src: "fonts/ember.woff2" }],
      },
      shape: { radius: "none" },
      motion: { personality: "calm" },
      dark: {
        colors: { background: "#1a1210", card: "#22171400", text: "#f6e9e2", primary: "#ff8a4c" },
        material: { noise: 0.05 },
        backdrop: { image: "images/coals.webp" },
      },
    },
  };
  const dark = { scheme: "dark", contrast: "normal", motion: "full" } as const;

  it("changes nothing until the setting names an installed theme", () => {
    const before = resolveTheme(themes, dark, os);
    expect(resolveTheme(themes, { ...dark, active: "" }, os, [ember])).toEqual(before);
    expect(resolveTheme(themes, { ...dark, active: "example.gone" }, os, [ember])).toEqual(before);
    expect(before.fonts).toEqual([]);
    expect(before.fixes).toEqual([]);
    expect(before.active).toBeUndefined();
  });

  it("goes over the policy layers with all its layers", () => {
    const state = resolveTheme(themes, { ...dark, active: "example.ember" }, os, [ember]);
    expect(state.active).toBe("example.ember");
    expect(state.themes).toEqual(["desk.theme.dark", "example.ember"]);
    expect(state.tokens).toMatchObject({
      background: "#1a1210",
      primary: "#ff8a4c",
      accent: "#ff8a4c",
      success: "#5dbe5f",
      radiusMd: "0px",
      motionFast: "220ms",
      noise: "0.05",
      fontSans: '"Ember Sans", sans-serif',
      backdrop: `url("${url("images/coals.webp")}")`,
    });
    expect(state.variables["--desk-radius-md"]).toBe("0px");
    expect(state.fonts).toEqual([{ family: "Ember Sans", url: url("fonts/ember.woff2") }]);
  });

  it("is gated: a colour that does not read is fixed and reported", () => {
    const state = resolveTheme(themes, { ...dark, active: "example.ember" }, os, [ember]);
    // card #22171400 is fully transparent: text is measured on it as on what lies below, so it passes,
    // while the desk's own textMuted on the new background must still reach 4.5:1.
    for (const fix of state.fixes) expect(fix.ratio).toBeGreaterThanOrEqual(3);
    const dim: InstalledTheme = {
      ...ember,
      theme: { dark: { colors: { background: "#202020", text: "#3a3a3a" } } },
    };
    const gated = resolveTheme(themes, { ...dark, active: "example.ember" }, os, [dim]);
    expect(gated.fixes.map((f) => f.token)).toContain("text");
    expect(gated.tokens.text).not.toBe("#3a3a3a");
  });

  it("keeps its shared layers in a scheme it has no variant for, with the desk's palette", () => {
    const state = resolveTheme(themes, { ...dark, scheme: "light", active: "example.ember" }, os, [
      ember,
    ]);
    expect(state.tokens.background).toBe("#fdfcf8");
    expect(state.tokens.radiusMd).toBe("0px");
    expect(state.tokens.text).toBe("#1e1833");
  });

  it("brings its own high contrast, derived from its colours, instead of the policy layers", () => {
    const light: InstalledTheme = {
      ...ember,
      theme: {
        light: {
          colors: {
            background: "#f6f1e7",
            card: "#fbf8f1",
            muted: "#efe7d8",
            popover: "#fbf8f1",
            hover: "#e9dfcc",
            text: "#6b6255",
            textMuted: "#7d7466",
            primaryText: "#2a4bb0",
          },
        },
      },
    };
    const state = resolveTheme(
      themes,
      { scheme: "light", contrast: "high", motion: "full", active: "example.ember" },
      os,
      [light],
    );
    expect(state.themes).not.toContain("desk.theme.light-contrast");
    expect(state.tokens.background).toBe("#f6f1e7");
    expect(state.fixes.map((f) => f.token)).toContain("text");
    // Darker for 7:1, but still the theme's warm grey, not black.
    expect(state.tokens.text).not.toBe("#000000");
    expect(state.tokens.text).not.toBe("#6b6255");
  });

  it("still stops motion under reduced motion", () => {
    const state = resolveTheme(themes, { ...dark, motion: "reduce", active: "example.ember" }, os, [
      ember,
    ]);
    expect(state.tokens.motionFast).toBe("0ms");
    expect(state.tokens.motionTheme).toBe("0ms");
  });

  // The compositor draws a window over the windows under it and cannot blur them: a see-through
  // title bar showed their text sharp through it (04 #18, Glass).
  describe("a window shows nothing of the windows under it", () => {
    const glass: InstalledTheme = {
      ...ember,
      id: "example.glass",
      theme: {
        dark: {
          colors: { background: "#0b1020", card: "#141a2e" },
          material: { opacity: 0.72, blur: 20 },
        },
      },
    };
    const opaque = (value: string | undefined) => parseColor(value ?? "")?.[3];

    it("draws a translucent theme's window as its card over the background, with no blur", () => {
      const state = resolveTheme(themes, { ...dark, active: "example.glass" }, os, [glass]);
      expect(state.tokens.surfaceOpacity).toBe("0.72");
      // #141a2e at 72% over #0b1020.
      expect(state.tokens.surface).toBe("#11172a");
      expect(opaque(state.variables["--desk-surface"])).toBe(1);
      expect(state.tokens.surfaceFilter).toBeUndefined();
      expect(state.variables["--desk-surface-filter"]).toBeUndefined();
    });

    it("draws a window whose card is see-through on the background", () => {
      const state = resolveTheme(themes, { ...dark, active: "example.ember" }, os, [ember]);
      expect(state.tokens.card).toBe("#22171400");
      expect(state.tokens.surface).toBe("#1a1210");
    });

    it("leaves a theme whose windows are opaque as it is", () => {
      const state = resolveTheme(themes, dark, os);
      expect(state.tokens.surface).toBeUndefined();
      expect(state.tokens.card).toBe(tokens.card);
    });
  });
});
