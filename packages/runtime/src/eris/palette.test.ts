// @vitest-environment jsdom

import { parseColor } from "@endue-ai/ui/theme";
import { afterEach, describe, expect, test } from "vitest";
import { ink, type Palette, readPalette, tonesOf } from "./palette";

const DARK = {
  "--desk-eris": "#e8c98a",
  "--desk-eris-gold-light": "#f5e2b4",
  "--desk-eris-gold-deep": "#d4a85f",
  "--desk-eris-frost": "#e9edf4",
  "--desk-eris-moon-lit": "#8f87a8",
  "--desk-text": "#f3f1ec",
  "--desk-background": "#141311",
  "--desk-warning": "#f5a524",
  "--desk-danger": "#ff5c5c",
};
const set = (tokens: Record<string, string>) => {
  for (const [name, value] of Object.entries(tokens))
    document.documentElement.style.setProperty(name, value);
};
afterEach(() => document.documentElement.removeAttribute("style"));

describe("Eris's colours", () => {
  test("come from the theme's tokens", () => {
    set(DARK);
    expect(readPalette()).toMatchObject({
      gold: "#e8c98a",
      goldLight: "#f5e2b4",
      goldDeep: "#d4a85f",
      frost: "#e9edf4",
      text: "#f3f1ec",
      ground: "#141311",
      warning: "#f5a524",
      danger: "#ff5c5c",
    });
  });

  test("her lines are her gold, her dots that gold lifted towards the desk's text", () => {
    set(DARK);
    const tones = tonesOf(readPalette(), "gold");
    expect(tones.line).toEqual([232, 201, 138]);
    expect(tones.goldDot).toEqual([212, 168, 95]);
    tones.dot.forEach((channel, i) => {
      expect(channel).toBeGreaterThan(tones.line[i] ?? 0);
      expect(channel).toBeLessThan([243, 241, 236][i] ?? 0);
    });
    // The person's voice is the silver violet of her moon: no more red than blue.
    expect(tones.voice[2]).toBeGreaterThanOrEqual(tones.voice[0]);
  });

  test("in a light theme the dots go darker than the gold, towards the dark text", () => {
    set({ ...DARK, "--desk-eris": "#9a6b12", "--desk-text": "#17151f" });
    const tones = tonesOf(readPalette(), "gold");
    const light = (c: readonly number[]) => (c[0] ?? 0) + (c[1] ?? 0) + (c[2] ?? 0);
    expect(light(tones.dot)).toBeLessThan(light(tones.line));
  });

  test("an alert draws her lines, dots and gold dots in its colour", () => {
    set(DARK);
    const palette = readPalette();
    expect(tonesOf(palette, "danger").line).toEqual([255, 92, 92]);
    expect(tonesOf(palette, "danger").goldDot).toEqual([255, 92, 92]);
    expect(tonesOf(palette, "warning").line).toEqual([245, 165, 36]);
    expect(tonesOf(palette, "gold")).toBe(tonesOf(palette, "gold"));
  });

  test("a tone is a colour a canvas takes, at an opacity kept between none and whole", () => {
    set(DARK);
    const tones = tonesOf(readPalette(), "gold");
    expect(ink(tones.line)).toBe("#e8c98a");
    expect(parseColor(ink(tones.line, 0.5))).toEqual([232, 201, 138, 0.5]);
    expect(parseColor(ink(tones.line, -1))?.[3]).toBe(0);
    expect(ink(tones.line, 4)).toBe("#e8c98a");
  });

  test("a theme without her tokens still gives colours a canvas can take", () => {
    const tones = tonesOf({} as Palette, "gold");
    for (const tone of [tones.line, tones.dot, tones.goldDot, tones.voice, tones.crest])
      expect(parseColor(ink(tone, 0.5))).toBeDefined();
  });
});
