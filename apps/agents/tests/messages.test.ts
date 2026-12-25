import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { app, catalog } from "./english";

const schema = JSON.parse(
  readFileSync(join(app, "../../specs/app/v0/messages.schema.json"), "utf8"),
);
const manifest = JSON.parse(readFileSync(join(app, "app.json"), "utf8")) as AppManifest;

/** Every quoted word of the page's modules and markup that looks like a message id. */
function quoted() {
  const sources = [...readdirSync(join(app, "ui")).filter((name) => /\.(js|html)$/.test(name))]
    .map((name) => readFileSync(join(app, "ui", name), "utf8"))
    .join("\n");
  return new Set([...sources.matchAll(/["`]([a-z][a-zA-Z$:{}.]*)["`]/g)].map((m) => m[1] ?? ""));
}

it("the catalogs fit the messages schema and hold every id the page reads, and only those", () => {
  const validate = new Ajv2020({ strict: true }).compile(schema);
  for (const language of ["en", "ko", "ja", "zh", "fr", "de"])
    expect(validate(catalog(language)), `${language}: ${JSON.stringify(validate.errors)}`).toBe(
      true,
    );
  const en = catalog();
  const read = quoted();
  const { surfaces = [], contributes } = manifest;
  const titles = [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage);
  for (const id of titles) expect(en, String(id)).toHaveProperty([String(id)]);
  const asked = (id: string) =>
    read.has(id) ||
    titles.includes(id) ||
    // Ids built from a state: `empty.chips.${source}.${status}`.
    [...read].some((r) => r.includes("${") && id.startsWith(r.slice(0, r.indexOf("${"))));
  expect(Object.keys(en).filter((id) => !asked(id))).toEqual([]);
});
