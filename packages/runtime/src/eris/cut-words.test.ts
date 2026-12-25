/**
 * Acceptance tests of #1309 (JV-02c, ADR 0612): the runtime hears the same cut-in words as the
 * core does over her voice (ADR 0610), finds one among the first three words, and none of them is a
 * yes to what she asks (JV-17).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import { describe, expect, test } from "vitest";
import { readAnswer } from "./ask-answer";
import { CUT_INS, cutIn, wordsOf } from "./cut-words";

/** The core's lists, read from its source: `("ko", &["잠깐", …])`. */
function coreCutIns(): Record<string, string[]> {
  const root = join(import.meta.dirname, "../../../..");
  const rust = readFileSync(join(root, "crates/desk-core/src/core_audio/cut_in/words.rs"), "utf8");
  const table = rust.slice(
    rust.indexOf("const CUT_INS"),
    rust.indexOf("];", rust.indexOf("const CUT_INS")),
  );
  const lists: Record<string, string[]> = {};
  for (const row of table.matchAll(/\(\s*"(\w\w)",\s*&\[([^\]]*)\]/gu)) {
    lists[row[1] ?? ""] = [...(row[2] ?? "").matchAll(/"([^"]+)"/gu)].map((m) => m[1] ?? "");
  }
  return lists;
}

describe("cut-in words", () => {
  test("holds the core's cut-ins", () => {
    const core = coreCutIns();
    expect(Object.keys(core).sort()).toEqual([...LANGUAGES].sort());
    for (const lang of LANGUAGES) expect([...CUT_INS[lang]], lang).toEqual(core[lang]);
  });

  test("finds a cut-in among the first three words", () => {
    const at = (lang: Language, text: string) => cutIn(lang, wordsOf(text));
    expect(at("ko", "잠깐만요")).toBe(1);
    expect(at("ko", "어 아니 그거 말고")).toBe(2);
    expect(at("en", "Hold on, open mail")).toBe(2);
    expect(at("en", "now open mail")).toBeNull();
    expect(at("en", "open the mail and stop")).toBeNull();
    expect(at("zh", "等一下我想问")).toBe(1);
    expect(at("ja", "ちょっと待って")).toBe(1);
    expect(at("de", "Nein, morgen")).toBe(1);
    expect(at("fr", "Attends, pas ça")).toBe(1);
  });

  test("no cut-in is a yes to her question", () => {
    for (const lang of LANGUAGES) {
      for (const phrase of CUT_INS[lang]) {
        for (const said of [
          phrase,
          `${phrase}!`,
          `${phrase[0]?.toUpperCase()}${phrase.slice(1)}.`,
        ]) {
          const kind = readAnswer(said, lang)?.kind;
          expect(["yes", "conversation", "all"], `${lang} "${said}" read as ${kind}`).not.toContain(
            kind,
          );
        }
      }
    }
  });
});
