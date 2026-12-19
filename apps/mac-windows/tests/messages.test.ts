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
type Message = string | Record<string, string>;
const catalog = (language: string): Record<string, Message> =>
  JSON.parse(readFileSync(join(app, `messages/${language}.json`), "utf8"));
const en = catalog("en");
/** Every form of a message, its plural forms in turn. */
const forms = (message: Message | undefined) =>
  typeof message === "object" ? Object.values(message) : [message ?? ""];

it("every catalog has the same ids, each with the same placeholders, and each id is used", () => {
  const ids = Object.keys(en);
  const holes = (message: Message | undefined) => [
    ...new Set(forms(message).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))),
  ];
  for (const language of LANGUAGES) {
    const other = catalog(language);
    expect(Object.keys(other).sort(), language).toEqual([...ids].sort());
    for (const id of ids) {
      // A plural's "one" may say 1 instead of {count}; every other form names what the English does.
      const asked = holes(en[id]).filter((hole) => hole !== "count");
      for (const hole of asked) expect(holes(other[id]), `${language} ${id}`).toContain(hole);
      expect(
        forms(other[id]).every((text) => text.length > 0),
        `${language} ${id}`,
      ).toBe(true);
    }
  }
  for (const id of ids) {
    // The problems' words are read as `problem.${kind}` and `problem.${kind}Body`.
    const problem = id.startsWith("problem.");
    expect(problem || source.includes(`"${id}"`), id).toBe(true);
  }
});
