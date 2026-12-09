// The catalogs: all six fit the messages schema, say the same ids and parameters as English, and
// hold every id the page and the controller read.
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

/** What the code looks up: whole ids, ids held in tables, and the beginnings of the ones it builds. */
function read() {
  const sources = readdirSync(join(app, "ui"))
    .filter((name) => /\.(js|html)$/.test(name))
    .map((name) => readFileSync(join(app, "ui", name), "utf8"))
    .join("\n");
  const all = (pattern: RegExp) => [...sources.matchAll(pattern)].map((match) => match[1] ?? "");
  const { surfaces = [], contributes } = json("app.json") as AppManifest;
  const titles = [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage);
  const firsts = new Set(Object.keys(catalog("en")).map((id) => id.split(".")[0]));
  return {
    ids: [
      ...all(/\bt\(\s*"([^"]+)"/g),
      // The page's own words: index.html names each text's id in a data attribute.
      ...all(/\bdata-(?:t|label|title|placeholder)="([^"]+)"/g),
      // Ids held in tables, read through t(table[key]).
      ...all(/"([a-z]+(?:\.[a-zA-Z]+)+)"/g).filter((id) => firsts.has(id.split(".")[0])),
      ...titles.filter((id) => id !== undefined),
    ],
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
  expect(ids.length).toBeGreaterThan(200);
  for (const id of ids) expect(en, id).toHaveProperty([id]);
  for (const start of starts)
    expect(
      Object.keys(en).some((id) => id.startsWith(start)),
      start,
    ).toBe(true);
});

it("the page's static markup says in English what its message says", () => {
  const html = readFileSync(join(app, "ui/index.html"), "utf8");
  const en = catalog("en");
  const fields = {
    t: /^>([^<]*)</,
    label: /^[^>]*?aria-label="([^"]*)"/,
    title: /^[^>]*?\stitle="([^"]*)"/,
    placeholder: /^[^>]*?placeholder="([^"]*)"/,
  };
  for (const [attribute, read] of Object.entries(fields))
    for (const at of html.matchAll(new RegExp(`data-${attribute}="([^"]+)"`, "g"))) {
      const rest = html.slice((at.index ?? 0) + at[0].length);
      // The text of a `data-t` element follows its tag; the others sit in the tag itself.
      const shown = read.exec(attribute === "t" ? rest.slice(rest.indexOf(">")) : rest)?.[1];
      expect(shown, at[1]).toBe(en[at[1] ?? ""]);
    }
});
