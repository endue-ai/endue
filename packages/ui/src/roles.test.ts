/**
 * The roles endue.ai/design has that the desk lacked (LK-03, #1467): a 16px corner, the briefing
 * title, the attention status and a document's paper, as tokens every theme answers and kit classes a
 * page uses.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as ui from "./index";
import { joinSheets } from "./sheets";
import { compileTheme, gate, NON_TEXT_PAIRS, RADIUS, TEXT_PAIRS } from "./theme/index";

const tokens = ui.tokens as Readonly<Record<string, string>>;
const base = joinSheets((name) => readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
/** The declarations of the rule for `selector` in the served sheet. */
const rule = (selector: string) => {
  const at = base.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`no rule for ${selector}`);
  return base.slice(at, base.indexOf("}", at));
};

describe("the roles of endue.ai/design", () => {
  it("has a 16px radius step that the shape presets set", () => {
    expect(tokens.radiusXl).toBe("16px");
    expect(ui.tokensCss()).toContain("--desk-radius-xl: 16px;");
    expect(Object.fromEntries(Object.entries(RADIUS).map(([k, v]) => [k, v.radiusXl]))).toEqual({
      none: "0px",
      subtle: "8px",
      soft: "16px",
      round: "24px",
    });
  });

  it("has the briefing title as a text role", () => {
    expect(tokens.textBrief).toBe("32px");
    expect(compileTheme({ type: { scale: 1.25 }, dark: {} }, "dark").tokens.textBrief).toBe("40px");
    const brief = rule(".desk-brief");
    expect(brief).toContain("font-size: var(--desk-text-brief)");
    expect(brief).toContain("font-weight: 700");
    expect(brief).toContain("letter-spacing: -0.03em");
  });

  it("has the attention status with its soft surface and text", () => {
    const colors = ui.colors as Readonly<Record<string, string>>;
    expect(colors.statusAttention).toBe("#e0738a");
    expect(colors.statusAttentionSoft).toBe("rgba(224, 115, 138, 0.14)");
    expect(colors.statusAttentionText).toBe("#fa8aa1");
    const text = TEXT_PAIRS.map((p) => p.join(" "));
    expect(text).toEqual(
      expect.arrayContaining([
        "statusAttentionText card",
        "statusAttentionText background",
        "statusAttentionText card statusAttentionSoft",
        "text card statusAttentionSoft",
      ]),
    );
    expect(NON_TEXT_PAIRS.map((p) => p.join(" "))).toContain("statusAttention card");
    const dim = gate({ ...colors, statusAttentionText: "#7a3040" });
    expect(dim.fixes.map((f) => f.token)).toContain("statusAttentionText");
  });

  it("draws a page on paper with the kit", () => {
    const paper = rule(".desk-paper");
    expect(paper).toContain("background: var(--desk-paper)");
    expect(paper).toContain("color: var(--desk-paper-text)");
    // The kit's parts on a page read the paper's text and hairline, not the theme's.
    expect(paper).toContain("--desk-text: var(--desk-paper-text)");
    expect(paper).toContain("--desk-text-muted: var(--desk-paper-text-muted)");
    expect(paper).toContain("--desk-border: var(--desk-paper-border)");
  });
});
