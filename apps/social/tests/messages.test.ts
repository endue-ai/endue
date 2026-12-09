// The app has no page: its words are its commands' titles. Each says in every language what the
// manifest says in English, and the catalogs hold no other id.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const manifest = JSON.parse(readFileSync(join(app, "app.json"), "utf8")) as {
  messages: string;
  contributes: { commands: { title: string; titleMessage: string }[] };
};
const catalog = (language: string): Record<string, string> =>
  JSON.parse(readFileSync(join(app, manifest.messages, `${language}.json`), "utf8"));

it("every command title has a message in every language, and English says the title", () => {
  const ids = manifest.contributes.commands.map((c) => c.titleMessage);
  expect(ids.length).toBeGreaterThan(0);
  for (const { title, titleMessage } of manifest.contributes.commands)
    expect(catalog("en")[titleMessage]).toBe(title);
  for (const language of LANGUAGES)
    expect(Object.keys(catalog(language)).sort()).toEqual([...ids].sort());
});

it("the other five languages word each title themselves", () => {
  for (const language of LANGUAGES.filter((l) => l !== "en"))
    for (const [id, text] of Object.entries(catalog(language))) {
      expect(text, `${language} ${id}`).not.toBe(catalog("en")[id]);
      expect(text).not.toMatch(/\{/);
    }
});
