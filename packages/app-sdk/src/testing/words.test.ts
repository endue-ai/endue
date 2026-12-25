import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LANGUAGES } from "@endue-ai/bridge";
import { afterAll, describe, expect, it } from "vitest";
import { appWords } from "./words";

const folder = mkdtempSync(join(tmpdir(), "app-words-"));
const own: Record<string, Record<string, string>> = {
  en: { hello: "Hello, {name}", only: "English only" },
  ko: { hello: "안녕, {name}" },
};
for (const language of LANGUAGES)
  writeFileSync(join(folder, `${language}.json`), JSON.stringify(own[language] ?? {}));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("appWords", () => {
  const { catalogs, sayIn, say } = appWords(folder);

  it("reads every language's catalog from the folder", () => {
    expect(Object.keys(catalogs)).toEqual([...LANGUAGES]);
    expect(catalogs.ko).toEqual(own.ko);
  });

  it("says a message in English by default, filled with its parameters", () => {
    expect(say("hello", { name: "Eris" })).toBe("Hello, Eris");
  });

  it("says it in another language, falling back to English, then to the id", () => {
    const ko = sayIn("ko");
    expect(ko("hello", { name: "Eris" })).toBe("안녕, Eris");
    expect(ko("only")).toBe("English only");
    expect(ko("missing")).toBe("missing");
  });
});
