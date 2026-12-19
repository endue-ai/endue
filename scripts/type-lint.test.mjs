import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BASELINES, compare, judgeRule, lintCss, lintHtml, pxOf, run } from "./type-lint.mjs";

const rules = (css) => lintCss(css).map((f) => `${f.line} ${f.rule}`);

describe("type-lint", () => {
  it("reads a size's px from its role, px or pt, and leaves relative sizes alone", () => {
    assert.equal(pxOf("var(--desk-text-2xs)"), 11);
    assert.equal(pxOf("var(--desk-text-xs)"), 12);
    assert.equal(pxOf("var(--desk-text-sm)"), 14);
    assert.equal(pxOf("var(--desk-text-brief)"), 32);
    assert.equal(pxOf("13px"), 13);
    assert.equal(pxOf("9pt"), 12);
    assert.equal(pxOf("0.85em"), undefined);
    assert.equal(pxOf("inherit"), undefined);
  });

  it("counts a text size worked out in page CSS", () => {
    const css = [
      ".a { font-size: calc(var(--desk-text-sm) - 1px); }",
      ".b { font: calc(var(--desk-text-sm) + 1px) / 1.5 var(--desk-font-sans); }",
      ".c { font-size: var(--desk-text-sm); }",
      ".d { font-size: calc(var(--zoom) * 1em); }",
    ].join("\n");
    assert.deepEqual(rules(css), ["1 derived", "2 derived"]);
  });

  it("counts 11px outside a badge, a count, a rail or an axis", () => {
    const css = [
      ".tab-badge { font-size: var(--desk-text-2xs); }",
      ".unread-count { font-size: var(--desk-text-2xs); }",
      ".rail-label { font-size: var(--desk-text-2xs); }",
      ".week-axis span { font-size: var(--desk-text-2xs); }",
      ".hint { font-size: var(--desk-text-2xs); color: var(--desk-text-muted); }",
      ".tiny { font-size: 10px; }",
    ].join("\n");
    assert.deepEqual(rules(css), ["5 2xs", "6 2xs"]);
  });

  it("counts 12px or less on body text, not on secondary text in text-muted or a status's text", () => {
    const css = [
      ".row-title { font-size: var(--desk-text-xs); }",
      ".row-desc { font-size: var(--desk-text-xs); color: var(--desk-text-muted); }",
      ".value {",
      "  color: var(--desk-text);",
      "  font: var(--desk-text-xs) / 1.5 var(--desk-font-sans);",
      "}",
      ".name { font-size: var(--desk-text-sm); }",
      ".twelve { font-size: 12px; }",
      ".field-error { color: var(--desk-danger-text); font-size: var(--desk-text-xs); }",
      ".needs { color: var(--desk-status-attention-text); font-size: 12px; }",
      ".tinted { color: var(--desk-danger); font-size: 12px; }",
    ].join("\n");
    assert.deepEqual(rules(css), ["1 small", "5 small", "8 small", "11 small"]);
  });

  it("leaves a dense view its sizes: a file, a rule, the line before it or inside it", () => {
    const file = [
      "/* The result grid: a table. type: dense */",
      ".cell { font-size: var(--desk-text-xs); }",
    ];
    assert.deepEqual(rules(file.join("\n")), []);
    const css = [
      "/* About the page. */",
      ".cell { font-size: var(--desk-text-xs); } /* type: dense */",
      "/* type: dense */",
      ".gutter { font-size: var(--desk-text-2xs); }",
      ".code {",
      "  /* type: dense: the editor */",
      "  font: var(--desk-text-xs) / 1.5 var(--desk-font-mono);",
      "}",
      ".body { font-size: var(--desk-text-xs); }",
      ".derived { font-size: calc(var(--desk-text-xs) - 1px); } /* type: dense */",
    ].join("\n");
    assert.deepEqual(rules(css), ["9 small", "10 derived"]);
  });

  it("takes type: label for a badge, a count, a rail label or an axis by another name", () => {
    const css = [
      "/* type: label */",
      ".pip { font-size: var(--desk-text-2xs); }",
      ".pip2 { font-size: var(--desk-text-2xs); }",
    ].join("\n");
    assert.deepEqual(rules(css), ["3 2xs"]);
  });

  it("reads a size through !important", () => {
    const css = [
      ".a { font-size: var(--desk-text-2xs) !important; }",
      ".b { font: var(--desk-text-xs)/1.5 var(--desk-font-sans) !important; }",
      ".c { font-size: var(--desk-text-sm) !important; }",
    ].join("\n");
    assert.deepEqual(rules(css), ["1 2xs", "2 small"]);
  });

  it("takes type: miniature for a picture of a page drawn smaller", () => {
    const file = [
      "/* A theme's card: the desk drawn small. type: miniature */",
      ".t { font-size: 9px; }",
    ];
    assert.deepEqual(rules(file.join("\n")), []);
    const css = [
      "/* The studio. */",
      "/* type: miniature */",
      ".mock-title { font-size: var(--desk-text-2xs); }",
      ".mock-button { font-size: var(--desk-text-2xs); } /* type: miniature */",
      ".page-title { font-size: var(--desk-text-2xs); }",
    ].join("\n");
    assert.deepEqual(rules(css), ["5 2xs"]);
  });

  it("holds no target to a baseline: every page follows the text roles", () => {
    const left = existsSync(BASELINES)
      ? readdirSync(BASELINES).filter((f) => f.endsWith(".json"))
      : [];
    assert.deepEqual(left, []);
  });

  it("reads nested rules with their own declarations", () => {
    const css = [
      "@media (max-width: 600px) {",
      "  .title { font-size: var(--desk-text-xs); }",
      "}",
    ].join("\n");
    assert.deepEqual(rules(css), ["2 small"]);
  });

  it("reads the stylesheets of a page's <style> at their lines", () => {
    const page = [
      "<!doctype html>",
      "<style>",
      "  .a { font-size: var(--desk-text-xs); }",
      "</style>",
    ];
    assert.deepEqual(
      lintHtml(page.join("\n")).map((f) => `${f.line} ${f.rule}`),
      ["3 small"],
    );
  });

  it("judges a rule with no size as nothing", () => {
    assert.deepEqual(judgeRule({ selector: ".a", color: "red" }), []);
  });

  it("fails above the baseline and only notes below it", () => {
    const over = compare("notes", { derived: 2, "2xs": 0, small: 1 }, { derived: 1, small: 3 });
    assert.deepEqual(over.problems, ["notes: 2 derived text size(s), baseline allows 1"]);
    assert.deepEqual(over.notes, ["notes: 1 small text size(s), below the baseline's 3"]);
  });

  it("holds every target to its baseline, and --update writes it", () => {
    const root = mkdtempSync(join(tmpdir(), "type-lint-"));
    const baselines = join(root, "baselines");
    mkdirSync(join(root, "apps/notes/ui"), { recursive: true });
    mkdirSync(baselines);
    writeFileSync(
      join(root, "apps/notes/ui/style.css"),
      ".a { font-size: var(--desk-text-xs); }\n.b { font-size: calc(var(--desk-text-sm) - 1px); }\n",
    );
    const quiet = console.error;
    console.error = () => {};
    try {
      assert.equal(run([], root, baselines), false);
      assert.equal(run(["--update"], root, baselines), true);
      assert.equal(run([], root, baselines), true);
    } finally {
      console.error = quiet;
    }
  });
});
