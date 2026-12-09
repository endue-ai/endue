// The command titles read from the catalogs: every language has each, and the English one is the manifest's title.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../app.json";

const read = (language: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "../messages", `${language}.json`), "utf8"));

describe("the command titles in six languages", () => {
  it("name a message in every language, and English says the title", () => {
    const commands = manifest.contributes.commands as { title: string; titleMessage?: string }[];
    for (const command of commands) {
      const id = command.titleMessage as string;
      expect(read("en")[id]).toBe(command.title);
      for (const language of ["ko", "ja", "zh", "fr", "de"]) {
        expect(typeof read(language)[id]).toBe("string");
      }
      expect(read("ko")[id]).not.toBe(command.title);
    }
  });
});
