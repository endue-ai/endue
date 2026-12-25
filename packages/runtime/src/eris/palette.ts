/**
 * Eris's colours: read from the theme's tokens (--desk-eris-*) once per mount and again per theme,
 * then mixed for the canvas, which takes no `color-mix()` of tokens. Gold is her own voice; the
 * silver violet of her moon is the person's (ADR 0570).
 */
import { formatColor, parseColor } from "@endue-ai/ui/theme";
import type { Look } from "./states";

/** The tokens as the theme gives them. */
export interface Palette {
  /** Her gold: links, glow and cloud. */
  gold: string;
  goldLight: string;
  goldDeep: string;
  frost: string;
  warning: string;
  danger: string;
  white: string;
  moonDark: string;
  moonLit: string;
  shade: string;
  /** The desk's text: her dots are her gold lifted towards it, so they read in light and dark. */
  text: string;
  /** The desk's background: the opaque ground her body is drawn on. */
  ground: string;
}

export function readPalette(root: Element = document.documentElement): Palette {
  const css = getComputedStyle(root);
  const token = (key: string) => css.getPropertyValue(`--desk-${key}`).trim();
  return {
    gold: token("eris"),
    goldLight: token("eris-gold-light"),
    goldDeep: token("eris-gold-deep"),
    frost: token("eris-frost"),
    white: token("eris-white"),
    shade: token("eris-shade"),
    text: token("text"),
    ground: token("background"),
    moonDark: token("eris-moon-dark"),
    moonLit: token("eris-moon-lit"),
    warning: token("warning"),
    danger: token("danger"),
  };
}

export type Rgb = readonly [number, number, number];

/** What the painters draw in, as numbers they can mix and fade. */
export interface Tones {
  /** Links, glow and cloud: her gold, or the alert's colour. */
  line: Rgb;
  /** Dots: the line lifted towards the desk's text. */
  dot: Rgb;
  /** Her gold dots. */
  goldDot: Rgb;
  /** The person's voice in the cloud, and its crest. */
  voice: Rgb;
  crest: Rgb;
}

/** No token to read: a theme that names none of hers. The scene paints nothing without her gold. */
const NONE: Rgb = [0, 0, 0];
const rgbOf = (color: string | undefined, or: Rgb): Rgb => {
  const c = color ? parseColor(color) : undefined;
  return c ? [c[0], c[1], c[2]] : or;
};

export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** A tone as a colour a canvas takes, at an opacity. */
export const ink = (c: Rgb, alpha = 1): string =>
  formatColor([c[0], c[1], c[2], Math.min(1, Math.max(0, alpha))]);

const mixed = new WeakMap<Palette, Map<Look["lines"], Tones>>();

/** The tones of a palette for one kind of line; mixed once per palette. */
export function tonesOf(palette: Palette, lines: Look["lines"]): Tones {
  let known = mixed.get(palette);
  if (!known) {
    known = new Map();
    mixed.set(palette, known);
  }
  let tones = known.get(lines);
  if (!tones) {
    const gold = rgbOf(palette.gold || palette.frost, NONE);
    const line = lines === "gold" ? gold : rgbOf(palette[lines], gold);
    const frost = rgbOf(palette.frost, rgbOf(palette.text, line));
    tones = {
      line,
      dot: blend(line, rgbOf(palette.text, line), 0.58),
      goldDot: lines === "gold" ? rgbOf(palette.goldDeep, gold) : line,
      voice: blend(rgbOf(palette.moonLit, frost), frost, 0.6),
      crest: frost,
    };
    known.set(lines, tones);
  }
  return tones;
}
