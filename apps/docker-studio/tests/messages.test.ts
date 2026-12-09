// The catalogs: all six fit the messages schema, say the same ids and parameters as English, and
// hold every id the page reads (and nothing it does not).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest, MessageCatalog } from "../../../packages/bridge/src/index";
import { app } from "./words";

const json = (path: string) => JSON.parse(readFileSync(join(app, path), "utf8"));
const catalog = (language: string): MessageCatalog => json(`messages/${language}.json`);
const schema = JSON.parse(
  readFileSync(join(app, "../../specs/app/v0/messages.schema.json"), "utf8"),
);
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();

/** What the page's modules look up: whole ids, and the beginnings of those they build. */
function read() {
  const sources = readdirSync(join(app, "ui"))
    .filter((name) => /\.js$/.test(name))
    .map((name) => readFileSync(join(app, "ui", name), "utf8"))
    .join("\n");
  const all = (pattern: RegExp) => [...sources.matchAll(pattern)].map((match) => match[1] ?? "");
  const { surfaces = [], contributes } = json("app.json") as AppManifest;
  const titles = [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage);
  return {
    ids: [...all(/\bt\(\s*"([^"]+)"/g), ...titles.filter((id) => id !== undefined)],
    starts: all(/\bt\(\s*`([a-zA-Z.]+)\$\{/g),
  };
}

it("the catalogs fit the schema, every language has English's ids and parameters, and they hold every id the code reads", () => {
  const validate = new Ajv2020({ strict: true }).compile(schema);
  const en = catalog("en");
  for (const language of ["en", "ko", "ja", "zh", "fr", "de"]) {
    const own = catalog(language);
    expect(validate(own), `${language}: ${JSON.stringify(validate.errors)}`).toBe(true);
    expect(Object.keys(own), language).toEqual(Object.keys(en));
    for (const [id, message] of Object.entries(en))
      expect(blanks(own[id]), `${language} ${id}`).toEqual(blanks(message));
  }
  const { ids, starts } = read();
  expect(ids.length).toBeGreaterThan(300);
  for (const id of ids) expect(en, id).toHaveProperty([id]);
  for (const start of starts)
    expect(
      Object.keys(en).some((id) => id.startsWith(start)),
      start,
    ).toBe(true);
});

it("the manifest's titles are English's and the window's is in every language", () => {
  const en = catalog("en");
  const { surfaces = [] } = json("app.json") as AppManifest;
  expect(en["surface.main"]).toBe(surfaces[0]?.title);
  for (const language of ["ko", "ja", "zh", "fr", "de"])
    expect(catalog(language)["command.open"], language).toContain("Docker Studio");
});
