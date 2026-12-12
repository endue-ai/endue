/**
 * Acceptance tests of #1309 (JV-02c, ADR 0612): the runtime's go-on and say-again words are the
 * grammar's `GoOn` and `SayAgain` rules (desk-spoken), so a line reads the same with hands-free
 * use on or off, and request words around them do not matter.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { GO_ON, goesOn, SAY_AGAIN, saysAgain } from "./talk-again";

/** The phrases of `command`'s rules in the grammar of `lang`: `rule("계속해", … Command::GoOn)`. */
function rules(lang: string, command: string): string[] {
  const root = join(import.meta.dirname, "../../../..");
  const rust = readFileSync(join(root, `crates/desk-spoken/src/grammar/${lang}.rs`), "utf8");
  const rule = new RegExp(
    `rule\\(\\s*"([^"]+)",\\s*Make::Just\\(\\|\\| Command::${command}\\)`,
    "gu",
  );
  return [...rust.matchAll(rule)].map((m) => m[1] ?? "");
}

describe("go on and say again", () => {
  test("matches the grammar's go-on and say-again rules", () => {
    for (const lang of LANGUAGES) {
      expect([...GO_ON[lang]], lang).toEqual(rules(lang, "GoOn"));
      expect([...SAY_AGAIN[lang]], lang).toEqual(rules(lang, "SayAgain"));
    }
  });

  test("reads the words as said, with request words and punctuation", () => {
    expect(goesOn("계속해.", "ko")).toBe(true);
    expect(goesOn("계속 해", "ko")).toBe(true);
    expect(goesOn("Go on, please", "en")).toBe(true);
    expect(saysAgain("다시 말해 줘", "ko")).toBe(true);
    expect(saysAgain("Say that again?", "en")).toBe(true);
    expect(saysAgain("もう一度言ってください", "ja")).toBe(true);
    expect(goesOn("계속해서 메일 정리해", "ko")).toBe(false);
    expect(saysAgain("again", "en")).toBe(false);
  });
});
