/**
 * The endue theme against endue.ai/design (ADR 0265). `docs/reference/endue-design/tokens.json` is a
 * copy of the tokens that site publishes; every role colour and shadow of the endue theme, light and
 * dark, is the value the site gives the same role. What the desk keeps apart is listed with its
 * reason, so a value that drifts is a failing test.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { LIGHT_COLORS } from "../../../packages/runtime/src/core/colors";
import { colors } from "../../../packages/ui/src/index";
import { parseColor } from "../../../packages/ui/src/theme/color";

type Scheme = "light" | "dark";
type SourceToken = { name: string; value: string | Record<Scheme, string> };

const read = (path: string) => JSON.parse(readFileSync(join(import.meta.dirname, path), "utf8"));
const source = read("../../../docs/reference/endue-design/tokens.json") as {
  color: { tokens: SourceToken[] };
  shadow: { tokens: SourceToken[] };
};
const manifest = read("../app.json") as AppManifest;
const theme = (scheme: Scheme) =>
  manifest.contributes?.themes?.find(
    (t) => t.scheme === scheme && (t.contrast ?? "normal") === "normal",
  )?.tokens ?? {};

const published = new Map(
  [...source.color.tokens, ...source.shadow.tokens].map((t) => [t.name, t.value]),
);
/** A token of the site in a scheme, with its `{name}` references followed. */
function design(name: string, scheme: Scheme): string {
  const value = published.get(name);
  if (value === undefined) throw new Error(`endue.ai/design has no token ${name}`);
  const own = typeof value === "string" ? value : value[scheme];
  const reference = /^\{(.+)\}$/.exec(own)?.[1];
  return reference ? design(reference, scheme) : own;
}

const status = (desk: string, site: string) => ({
  [desk]: site,
  [`${desk}Foreground`]: `${site}-foreground`,
  [`${desk}Text`]: `${site}-text`,
  [`${desk}Soft`]: `${site}-soft`,
  [`${desk}Border`]: `${site}-border`,
});
const numbered = (desk: string, site: string, count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [`${desk}${i + 1}`, `${site}-${i + 1}`]),
  );

/** The desk's role colour and the site's token for the same role. */
const ROLES: Record<string, string> = {
  background: "background",
  card: "card",
  muted: "muted",
  popover: "popover",
  hover: "accent",
  text: "foreground",
  textMuted: "muted-foreground",
  primary: "primary",
  primaryForeground: "primary-foreground",
  primaryHover: "primary-hover",
  primaryText: "primary-text",
  primarySubtle: "primary-subtle",
  primarySoft: "primary-soft",
  primaryBorder: "primary-border",
  accent: "primary",
  star: "star",
  // endue.ai's product mark (ADR 0778): its sheets give it the lavender, which the published tokens
  // name as `brand-lavender`.
  productMark: "brand-lavender",
  ...status("success", "success"),
  ...status("warning", "warning"),
  ...status("danger", "destructive"),
  ...status("info", "info"),
  // Needs the person (LK-03): a status of its own, apart from a failure, with a soft surface and text.
  statusAttention: "status-attention",
  statusAttentionSoft: "status-attention-soft",
  statusAttentionText: "status-attention-text",
  border: "border",
  input: "input",
  ring: "ring",
  tooltip: "tooltip",
  tooltipText: "tooltip-foreground",
  scrim: "overlay-scrim",
  shadowSm: "shadow-sm",
  shadowMd: "shadow-md",
  shadowLg: "shadow-lg",
  ...numbered("chart", "chart", 10),
  codeSurface: "code-surface",
  codeComment: "code-comment",
  codePunctuation: "code-punctuation",
  codeKeyword: "code-keyword",
  codeString: "code-string",
  codeNumber: "code-number",
  codeFunction: "code-function",
  codeTag: "code-tag",
  codeProperty: "code-property",
};

/**
 * Where the desk's value is not the site's for the same role: `is` names the site token it takes
 * instead, or the value itself, and `why` says what the desk needs that the site's value lacks.
 */
const APART: Record<Scheme, Record<string, { is: string; why: string }>> = {
  light: {
    // The desk reads a status fill as text on a card too (4.5:1), which the site's vivid light
    // fills do not reach, so a fill takes the site's text colour for the status and white ink.
    success: { is: "success-text", why: "a fill is read as text on a card" },
    successForeground: { is: "#ffffff", why: "ink on the darker fill" },
    warning: { is: "warning-text", why: "a fill is read as text on a card" },
    warningForeground: { is: "#ffffff", why: "ink on the darker fill" },
    danger: { is: "destructive-text", why: "a fill is read as text on a card" },
    info: { is: "info-text", why: "a fill is read as text on a card" },
    infoForeground: { is: "#ffffff", why: "ink on the darker fill" },
    // endue.ai's own sheets give the mark one step deeper in light (`--product-mark`), since the
    // lavender stands only 2.2:1 on white; the published tokens do not carry that step yet.
    productMark: { is: "#8f7ae8", why: "the lavender is 2.2:1 on white" },
  },
  dark: {},
};

/**
 * An `oklch()` value as a browser shows it on an sRGB screen: converted, then each channel cut to
 * its range. The theme holds those values, since the theme gate and the compositor read sRGB.
 */
function shown(value: string): string {
  const m = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(value);
  if (!m) return value;
  const [L, C, hue] = [Number(m[1]), Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const [a, b] = [C * Math.cos(hue), C * Math.sin(hue)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const k = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (linear: number) => {
    const v = Math.min(1, Math.max(0, linear));
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  };
  const rgb = [
    channel(4.0767416621 * l - 3.3077115913 * k + 0.2309699292 * s),
    channel(-1.2684380046 * l + 2.6097574011 * k - 0.3413193965 * s),
    channel(-0.0041960863 * l - 0.7034186147 * k + 1.707614701 * s),
  ];
  return `rgba(${rgb.join(", ")}, ${m[4] ?? 1})`;
}

const numbers = (value: string) =>
  value.replace(/\d*\.?\d+/g, (n) => String(Number(n))).replace(/\s+/g, "");
/** The same colour or shadow: hex against hex exactly, another notation within a rounding step. */
function same(ours: string, published: string): boolean {
  const theirs = shown(published);
  const a = parseColor(ours);
  const b = parseColor(theirs);
  if (!a || !b) return numbers(ours) === numbers(theirs);
  if (ours.startsWith("#") && theirs.startsWith("#"))
    return ours.toLowerCase() === theirs.toLowerCase();
  const close = (i: number, step: number) => Math.abs((a[i] ?? 0) - (b[i] ?? 0)) <= step;
  return close(0, 1) && close(1, 1) && close(2, 1) && close(3, 0.005);
}

describe("the endue theme against endue.ai/design", () => {
  it("names a token of the site for every role colour", () => {
    expect(Object.keys(ROLES).sort()).toEqual(Object.keys(colors).sort());
    for (const name of Object.values(ROLES)) expect(published.has(name), name).toBe(true);
  });

  describe.each(["dark", "light"] as const)("%s", (scheme) => {
    it("holds the site's value for every role, but for what is listed apart", () => {
      const tokens = theme(scheme);
      const drift: string[] = [];
      for (const [role, name] of Object.entries(ROLES)) {
        const apart = APART[scheme][role];
        const want = apart
          ? published.has(apart.is)
            ? design(apart.is, scheme)
            : apart.is
          : design(name, scheme);
        const have = tokens[role] ?? "";
        if (!same(have, want)) drift.push(`${role}: ${have} is not ${name}'s ${want}`);
      }
      expect(drift).toEqual([]);
    });

    it("lists nothing apart that the site's own value would serve", () => {
      for (const [role, apart] of Object.entries(APART[scheme])) {
        expect(apart.why.length, role).toBeGreaterThan(0);
        expect(same(theme(scheme)[role] ?? "", design(ROLES[role] ?? "", scheme)), role).toBe(
          false,
        );
      }
    });
  });

  it("keeps the fallback light colours of the runtime equal to the theme's", () => {
    const light = theme("light");
    for (const [role, value] of Object.entries(LIGHT_COLORS)) {
      if (typeof value === "string") expect(value, role).toBe(light[role]);
    }
  });
});
