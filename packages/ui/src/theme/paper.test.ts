/** A document's paper (LK-03, #1467): Ink in every theme unless the theme gives its own. */
import type { ThemePackage } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import * as ui from "../index";
import { compileTheme, contrast, gate, parseColor } from "./index";

const tokens = ui.tokens as Readonly<Record<string, string>>;
const INK = {
  paper: "#ffffff",
  paperText: "#18171a",
  paperTextMuted: "#6a6668",
  paperBorder: "#e8e6e5",
};
const ratio = (set: Record<string, string>, fg: string, bg: string) =>
  contrast(parseColor(set[fg] ?? "") ?? [0, 0, 0, 1], parseColor(set[bg] ?? "") ?? [0, 0, 0, 1]);

describe("a document's paper", () => {
  it("keeps Ink's paper when a theme leaves it out, in dark too", () => {
    expect(tokens).toMatchObject(INK);
    expect(ui.tokensCss()).toContain("--desk-paper: #ffffff;");
    for (const scheme of ["light", "dark"] as const) {
      const { tokens: own } = compileTheme({ dark: { colors: {} }, light: { colors: {} } }, scheme);
      for (const name of Object.keys(INK)) expect(own[name], `${scheme} ${name}`).toBeUndefined();
    }
  });

  it("compiles a theme's paper layer for each scheme", () => {
    const theme = {
      light: { paper: { surface: "#fbf6ea", text: "#2a2418", textMuted: "#6b604c" } },
      dark: { paper: { surface: "#1e1b16", text: "#f2ead8", border: "url(x.png)" } },
    } as unknown as ThemePackage;
    expect(compileTheme(theme, "light").tokens).toMatchObject({
      paper: "#fbf6ea",
      paperText: "#2a2418",
      paperTextMuted: "#6b604c",
    });
    const dark = compileTheme(theme, "dark").tokens;
    expect(dark).toMatchObject({ paper: "#1e1b16", paperText: "#f2ead8" });
    expect(dark.paperBorder).toBeUndefined();
  });

  it("holds text on paper at 4.5:1", () => {
    const faint = { ...tokens, paper: "#fbf6ea", paperText: "#b8ad98", paperTextMuted: "#d6cbb5" };
    const { tokens: fixed, fixes } = gate(faint);
    expect(fixes.map((f) => f.token).sort()).toEqual(["paperText", "paperTextMuted"]);
    expect(fixed.paper).toBe("#fbf6ea");
    expect(ratio(fixed, "paperText", "paper")).toBeGreaterThanOrEqual(4.5);
    expect(ratio(fixed, "paperTextMuted", "paper")).toBeGreaterThanOrEqual(4.5);
    expect(gate(tokens).fixes.filter((f) => f.token.startsWith("paper"))).toEqual([]);
  });
});
