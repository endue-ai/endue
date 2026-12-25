// The catalogs and the code agree: every id the code reads is in every language, none is spare.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { LANGUAGES } from "../../../packages/bridge/src/index";

const app = join(import.meta.dirname, "..");
const source = [
  ...readdirSync(join(app, "ui"))
    .filter((name) => /\.(js|html)$/.test(name))
    .map((name) => readFileSync(join(app, "ui", name), "utf8")),
  readFileSync(join(app, "app.json"), "utf8"),
].join("\n");
const catalog = (language: string): Record<string, string> =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));
const en = catalog("en");

it("every catalog has the same ids, each with the same placeholders, and each id is used", () => {
  const ids = Object.keys(en);
  const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const language of LANGUAGES) {
    const other = catalog(language);
    expect(Object.keys(other).sort(), language).toEqual([...ids].sort());
    for (const id of ids)
      expect(holes(other[id] ?? ""), `${language} ${id}`).toEqual(holes(en[id] ?? ""));
  }
  const ends = ["restart", "shut-down", "log-out"];
  const acts = ["sleep-display", "lock", "sleep", "screenshot", "record", ...ends];
  for (const id of ids) {
    const act = id.startsWith("act.") && acts.includes(id.slice(4));
    expect(act || source.includes(`"${id}"`), id).toBe(true);
  }
});
