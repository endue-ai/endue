// The catalogs and the code agree: every id the code reads is there in every language, none is spare.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(join(app, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : /\.(js|html)$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );
const source = [
  ...files("ui").map((name) => readFileSync(join(app, name), "utf8")),
  readFileSync(join(app, "app.json"), "utf8"),
].join("\n");
const catalog = (language: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));
const en = catalog("en");

it("every id the code reads is in every catalog, and every id of the catalog is read", () => {
  const read = [
    ...[...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/"titleMessage": "([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[
      ...source.matchAll(
        /"((?:state|button|preview|menu|toast|notice|access)\.[a-zA-Z]+|tabs?|preview)"/g,
      ),
    ].map((m) => m[1] ?? ""),
    // later.<type> for the components the engine does not draw yet; kinds.<kind> for the item kinds
    ...["calendar", "kanban", "chart", "detail"].map((type) => `later.${type}`),
    ...[
      "event",
      "message",
      "task",
      "note",
      "file",
      "person",
      "entry",
      "metric",
      "run",
      "record",
    ].map((kind) => `kinds.${kind}`),
  ];
  expect(read.length).toBeGreaterThan(40);
  for (const language of LANGUAGES)
    for (const id of read) expect(catalog(language), id).toHaveProperty([id]);
  expect(Object.keys(en).filter((id) => !read.includes(id) && !id.startsWith("command."))).toEqual(
    [],
  );
  for (const command of source.matchAll(/"titleMessage": "command\.([a-zA-Z]+)"/g))
    expect(en, command[1]).toHaveProperty([`command.${command[1]}`]);
});

it("the kinds an item can be are all named in the catalog", () => {
  const schema = readFileSync(join(app, "../../specs/item/v0/item.schema.json"), "utf8");
  const kinds = [...schema.matchAll(/"kind": \{ "const": "([a-z]+)" \}/g)].map((m) => m[1] ?? "");
  expect(kinds.length).toBeGreaterThan(5);
  for (const kind of kinds) expect(en, kind).toHaveProperty([`kinds.${kind}`]);
});
