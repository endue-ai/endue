import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { zipOf } from "./fixtures";
import { catalogs, file, LANGUAGES, mount, READ, words } from "./harness";

const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();
const PACK = zipOf([
  { name: "a.txt", data: "aa" },
  { name: "sub/b.txt", data: "bbb" },
]);

describe("the catalogs", () => {
  it("fit the messages schema, and every language has English's ids and parameters", () => {
    const schema = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../specs/app/v0/messages.schema.json"), "utf8"),
    );
    const validate = new Ajv2020({ strict: true }).compile(schema);
    for (const language of LANGUAGES) {
      expect(validate(catalogs[language]), `${language}: ${JSON.stringify(validate.errors)}`).toBe(
        true,
      );
      expect(Object.keys(catalogs[language])).toEqual(Object.keys(catalogs.en));
      for (const [id, message] of Object.entries(catalogs.en))
        expect(blanks(catalogs[language][id]), `${language} ${id}`).toEqual(blanks(message));
    }
  });
});

describe("the app in the desk's language", () => {
  it("words the archive in Japanese, and follows a change to English without losing the selection", async () => {
    const PATH = "~/Downloads/pack.zip";
    const mounted = await mount({
      files: { [PATH]: PACK },
      grants: [READ("~/Downloads")],
      language: "ja",
    });
    await mounted.host.command("desk.files.visit", file(PATH));
    await mounted.settle();
    const first = mounted.view.archives.at(-1);
    expect(first?.summary).toContain("ファイル");
    expect(first?.summary).not.toContain("files");
    mounted.host.language("en");
    await mounted.settle();
    const then = mounted.view.archives.at(-1);
    expect(then?.summary).toBe(
      `${words("count.files", { count: 2 })}, ${words("count.folders", { count: 1 })}, 5 bytes`,
    );
    expect(then?.selected).toBe(first?.selected);
    expect(then?.name).toBe("pack.zip");
  });
});
