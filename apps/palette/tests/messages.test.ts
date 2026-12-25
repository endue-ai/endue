// The catalogs and the code agree: every id the code reads is there in every language, none is spare.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const files = (dir: string): string[] =>
  readdirSync(join(app, dir), { withFileTypes: true }).flatMap((entry) =>
    /\.(js|html)$/.test(entry.name) ? [join(dir, entry.name)] : [],
  );
const source = [
  ...files("ui").map((name) => readFileSync(join(app, name), "utf8")),
  readFileSync(join(app, "app.json"), "utf8"),
].join("\n");
const catalog = (language: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));

it("every id the code reads is in every catalog, and every id of the catalog is read", () => {
  const read = [
    ...[...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/data-(?:t|label|example)="([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/"titleMessage": "([^"]+)"/g)].map((m) => m[1] ?? ""),
    // Ids held in tables and chosen by a condition.
    ...[...source.matchAll(/"((?:section|hint|hit|ask|error)\.[a-zA-Z]+)"/g)].map(
      (m) => m[1] ?? "",
    ),
    ...[...source.matchAll(/(?:titleId|placeholderId): "([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/\bt\([^"()]*\?\s*"([^"]+)"\s*:\s*"([^"]+)"/g)].flatMap((m) => [
      m[1] ?? "",
      m[2] ?? "",
    ]),
    // Chosen when a pick brings no title of its own.
    ...[...source.matchAll(/\?\s*undefined\s*:\s*"([a-z]+\.[a-zA-Z]+)"/g)].map((m) => m[1] ?? ""),
  ];
  expect(read.length).toBeGreaterThan(30);
  for (const language of LANGUAGES)
    for (const id of read) expect(catalog(language), id).toHaveProperty([id]);
  const spare = Object.keys(catalog("en")).filter((id) => !read.includes(id));
  expect(spare).toEqual([]);
});
