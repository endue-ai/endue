// The catalogs: every id the app reads is there and nothing else, and what a parser, a check or an
// edit says in English for an agent (said.js) is what English says on the page.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest, MessageCatalog } from "../../../packages/bridge/src/index";
import { LANGUAGES } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(app, path), "utf8");
const catalog = (language: string): MessageCatalog => JSON.parse(read(`messages/${language}.json`));
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();
const en = catalog("en");

const sources = readdirSync(join(app, "ui"), { recursive: true, encoding: "utf8" })
  .filter((name) => /\.(js|html)$/.test(name))
  .map((name) => read(join("ui", name)))
  .join("\n");
const { surfaces = [], contributes } = JSON.parse(read("app.json")) as AppManifest;

it("fits the messages schema in six languages, each with every English id and parameter", () => {
  const schema = JSON.parse(read("../../specs/app/v0/messages.schema.json"));
  const validate = new Ajv2020({ strict: true }).compile(schema);
  for (const language of LANGUAGES) {
    const one = catalog(language);
    expect(validate(one), JSON.stringify(validate.errors)).toBe(true);
    expect(Object.keys(one), language).toEqual(Object.keys(en));
    for (const [id, message] of Object.entries(en))
      expect(blanks(one[id]), `${language} ${id}`).toEqual(blanks(message));
  }
});

it("holds every id the app reads, and no other", () => {
  // An id is a whole string of the code, so any that looks like one and starts as one of ours does.
  const areas = new Set(Object.keys(en).map((id) => id.split(".")[0]));
  const places = new RegExp(`["'](?:${[...areas].join("|")})\\.[a-z]\\w*["']`, "g");
  const ids = new Set(
    [...(sources.match(places) ?? []).map((id) => id.slice(1, -1)), "title"].concat(
      [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage ?? ""),
    ),
  );
  expect(ids.size).toBeGreaterThan(250);
  expect([...ids].filter((id) => !(id in en))).toEqual([]);
  expect(Object.keys(en).filter((id) => !ids.has(id))).toEqual([]);
});

it("says to an agent what English says to the person", () => {
  const spoken = [
    ...sources.matchAll(
      /\b(?:said|new Fail|new Damaged)\(\s*(?:[\w.]+(?: [-+] \w+)?,\s*)?"([\w.]+)",\s*("(?:[^"\\]|\\.)*"|'[^']*')/g,
    ),
  ];
  expect(spoken.length).toBeGreaterThan(120);
  for (const [, id = "", text = ""] of spoken) {
    const words = text.startsWith("'") ? text.slice(1, -1) : JSON.parse(text);
    expect(words, id).toBe(en[id]);
  }
});
