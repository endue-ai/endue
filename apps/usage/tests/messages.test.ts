// Every language holds the same ids with the same blanks and plural forms, the catalogs fit the
// app's message schema, and the page reads no id they lack and they hold none it does not read.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { app, catalogs, json } from "./harness";

const schema = JSON.parse(
  readFileSync(join(app, "../../specs/app/v0/messages.schema.json"), "utf8"),
);
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();

/** What the page's modules look up: whole ids, and the beginnings of those they build. */
function read() {
  const sources = readdirSync(join(app, "ui"))
    .filter((name) => /\.(js|html)$/.test(name))
    .map((name) => readFileSync(join(app, "ui", name), "utf8"))
    .join("\n");
  const all = (pattern: RegExp) => [...sources.matchAll(pattern)].map((match) => match[1] ?? "");
  const { surfaces = [], contributes } = json("app.json") as AppManifest;
  const titles = [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage);
  return {
    ids: [
      ...all(/\bt\(\s*"([^"]+)"/g),
      ...all(/data-(?:t|label|tip)="([^"]+)"/g),
      ...titles.filter((id) => id !== undefined),
    ],
    starts: [...all(/\bt\(\s*`([a-zA-Z.]+)\$\{/g), ...all(/\bkey\(\s*"([a-zA-Z.]+)"/g)],
  };
}

it("all six languages hold the same ids and the catalogs hold every id the code reads", () => {
  const validate = new Ajv2020({ strict: true }).compile(schema);
  const en = catalogs.en;
  for (const [language, one] of Object.entries(catalogs)) {
    expect(validate(one), `${language}: ${JSON.stringify(validate.errors)}`).toBe(true);
    expect(Object.keys(one), language).toEqual(Object.keys(en));
    for (const [id, message] of Object.entries(en))
      expect(blanks(one[id]), `${language} ${id}`).toEqual(blanks(message));
  }
  expect(catalogs.ko.title).toBe("사용량");

  const { ids, starts } = read();
  expect(ids.length).toBeGreaterThan(30);
  for (const id of ids) expect(en, id).toHaveProperty([id]);
  for (const start of starts)
    expect(
      Object.keys(en).some((id) => id.startsWith(start)),
      start,
    ).toBe(true);
  // And nothing but what it reads.
  const spare = Object.keys(en).filter(
    (id) => !ids.includes(id) && !starts.some((start) => id.startsWith(start)),
  );
  expect(spare).toEqual([]);
});
