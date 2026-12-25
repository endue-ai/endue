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
    ...[...source.matchAll(/data-(?:t|label|tip|example)="([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/"titleMessage": "([^"]+)"/g)].map((m) => m[1] ?? ""),
    ...[...source.matchAll(/"((?:error|reminder|repeat|view|goto)\.[a-zA-Z0-9]+)"/g)].map(
      (m) => m[1] ?? "",
    ),
  ];
  expect(read.length).toBeGreaterThan(40);
  for (const language of LANGUAGES)
    for (const id of read) expect(catalog(language), id).toHaveProperty([id]);
  const quoted = new Set([...source.matchAll(/"([a-zA-Z0-9.]+)"/g)].map((m) => m[1] ?? ""));
  const starts = [...source.matchAll(/`([a-zA-Z.]+)\$\{/g)].map((m) => m[1] ?? "");
  const spare = Object.keys(en).filter(
    (id) =>
      !read.includes(id) &&
      !quoted.has(id) &&
      !starts.some((start) => id.startsWith(start)) &&
      !(id.startsWith("error.") && source.includes(`"${id.slice(6)}"`)) &&
      !(id.startsWith("command.") && source.includes(`"endue.calendar.${id.slice(8)}"`)),
  );
  expect(spare).toEqual([]);
});
