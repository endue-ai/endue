// Every language holds the same ids with the same blanks and plural forms, the catalogs fit the
// app's message schema, English says what the manifest and the view say, and the page, the
// manifest and the view read no id the catalogs lack and they hold none that nothing reads.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { expect, it } from "vitest";
import { app, catalogs, manifest, view } from "./fixtures";

const schema = JSON.parse(
  readFileSync(join(app, "../../specs/app/v0/messages.schema.json"), "utf8"),
);
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{[^{}"]+\}/g) ?? [])].sort();

/** Each id read, with the English the manifest or the view writes beside it, when it does. */
function read(): Map<string, string | undefined> {
  const ids = new Map<string, string | undefined>();
  const sources = readdirSync(join(app, "ui"))
    .filter((name) => /\.(js|html)$/.test(name))
    .map((name) => readFileSync(join(app, "ui", name), "utf8"))
    .join("\n");
  for (const match of sources.matchAll(/\bt\(\s*"([^"]+)"/g)) ids.set(match[1] ?? "", undefined);
  for (const match of sources.matchAll(/\["(detail\.[a-z]+)",/g))
    ids.set(match[1] ?? "", undefined);
  const { surfaces = [], contributes } = manifest();
  for (const one of [...surfaces, ...(contributes?.commands ?? [])])
    if (one.titleMessage) ids.set(one.titleMessage, one.title);
  const board = view();
  for (const field of board.fields ?? [])
    if (field.valueMessage) ids.set(field.valueMessage, field.value);
  for (const action of board.actions ?? [])
    if (action.titleMessage) ids.set(action.titleMessage, action.title);
  if (board.emptyMessage) ids.set(board.emptyMessage, board.empty);
  return ids;
}

it("all six languages hold the same ids and the catalogs hold every id Fleet reads", () => {
  const validate = new Ajv2020({ strict: true }).compile(schema);
  const en = catalogs.en;
  for (const [language, one] of Object.entries(catalogs)) {
    expect(validate(one), `${language}: ${JSON.stringify(validate.errors)}`).toBe(true);
    expect(Object.keys(one), language).toEqual(Object.keys(en));
    for (const [id, message] of Object.entries(en))
      expect(blanks(one[id]), `${language} ${id}`).toEqual(blanks(message));
  }
  expect(catalogs.ko.empty).not.toBe(en.empty);

  const ids = read();
  for (const [id, english] of ids) {
    expect(en, id).toHaveProperty([id]);
    if (english !== undefined) expect(en[id], id).toBe(english);
  }
  // And nothing but what is read.
  expect(Object.keys(en).filter((id) => !ids.has(id))).toEqual([]);
});

it("the other five languages word each message themselves, but the app's name", () => {
  // The same word in some languages: a name, a few words German and French share, and a list's
  // punctuation around an agent and its reason.
  const shared = new Set(["title", "detail.agent", "detail.branch", "notice.item"]);
  for (const [language, one] of Object.entries(catalogs)) {
    if (language === "en") continue;
    for (const [id, text] of Object.entries(one))
      if (!shared.has(id)) expect(text, `${language} ${id}`).not.toEqual(catalogs.en[id]);
  }
});
