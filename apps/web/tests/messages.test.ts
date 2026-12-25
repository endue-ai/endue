// The catalogs: every id the code reads and no more, and the English an agent reads is the page's.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { type AppManifest, LANGUAGES } from "../../../packages/bridge/src/index";
import { LABELS } from "../ui/detect.js";
import { app, catalogs, english, json } from "./harness";

const en = catalogs.en;
const ui = readdirSync(join(app, "ui"))
  .filter((name) => /\.(js|html)$/.test(name))
  .map((name) => readFileSync(join(app, "ui", name), "utf8"))
  .join("\n");
const all = (pattern: RegExp) => [...ui.matchAll(pattern)].map((match) => match[1] ?? "");
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();

/** What a reader throws or answers: a message's id, and its English. */
const said = [
  ...ui.matchAll(/(?:\bsaid|new Problem)\(\s*"([^"]+)",\s*("[^"]*"|`(?:[^`$]|\$\{[^}]*\})*`)/g),
].map(([, id = "", text = ""]) => ({ id, text: text.slice(1, -1) }));

const { surfaces = [], contributes } = json("app.json") as AppManifest;
const ids = [
  ...all(/\b(?:t|say|failed)\(\s*"([^"]+)"/g),
  ...all(/data-(?:t|label)="([^"]+)"/g),
  ...said.map(({ id }) => id),
  ...[...surfaces, ...(contributes?.commands ?? [])].flatMap((one) => one.titleMessage ?? []),
];
const starts = all(/\bt\(`([a-zA-Z.]+)\$\{/g);

describe("the catalogs", () => {
  it("fit the messages schema, and each language has every English id and parameter", () => {
    const schema = join(app, "../../specs/app/v0/messages.schema.json");
    const validate = new Ajv2020({ strict: true }).compile(
      JSON.parse(readFileSync(schema, "utf8")),
    );
    for (const language of LANGUAGES) {
      const catalog = catalogs[language];
      expect(validate(catalog), JSON.stringify(validate.errors)).toBe(true);
      expect(Object.keys(catalog), language).toEqual(Object.keys(en));
      for (const [id, message] of Object.entries(en))
        expect(blanks(catalog[id]), `${language} ${id}`).toEqual(blanks(message));
    }
  });

  it("hold every id the code reads, and nothing else", () => {
    expect(ids.length).toBeGreaterThan(60);
    for (const id of ids) expect(en, id).toHaveProperty([id]);
    for (const start of starts)
      expect(
        Object.keys(en).some((id) => id.startsWith(start)),
        start,
      ).toBe(true);
    const spare = Object.keys(en).filter(
      (id) => !ids.includes(id) && !starts.some((start) => id.startsWith(start)),
    );
    expect(spare).toEqual([]);
  });

  it("say in English what an agent reads", () => {
    const open = (text: string) => text.replace(/\$?\{[^}]*\}/g, "{}");
    expect(said.length).toBeGreaterThan(40);
    for (const { id, text } of said) {
      const message = en[id];
      const own = typeof message === "string" ? message : message?.other;
      expect(open(text), id).toBe(open(own ?? ""));
    }
    for (const [format, label] of Object.entries(LABELS))
      expect(english(`format.${format}`), format).toBe(label);
  });
});
