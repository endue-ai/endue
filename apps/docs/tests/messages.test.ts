// The words: six catalogs that fit the schema and say what English says, every id the code reads is
// in English, nothing in English is unread, and the page shows another language and follows a change.
// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { createView } from "../ui/view/view.js";
import { catalogs, en, LANGUAGES, say, words } from "./words";

const root = join(import.meta.dirname, "..");
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "vendor") return [];
    return statSync(path).isDirectory() ? sources(path) : /\.(js|html)$/.test(name) ? [path] : [];
  });
const code = [...sources(join(root, "ui")), join(root, "app.json")]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
const ids = Object.keys(catalogs.en);
/** The ids built from a list at the place they are shown. */
const BUILT = /^(format|noun)\./;

describe("the message catalogs", () => {
  it("fit the messages schema, and every language has every English id and parameter", () => {
    const schema = JSON.parse(
      readFileSync(join(root, "../../specs/app/v0/messages.schema.json"), "utf8"),
    );
    const validate = new Ajv2020({ strict: true }).compile(schema);
    const blanks = (message: unknown) =>
      [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();
    for (const language of LANGUAGES) {
      expect(validate(catalogs[language]), JSON.stringify(validate.errors)).toBe(true);
      expect(Object.keys(catalogs[language])).toEqual(ids);
      for (const [id, message] of Object.entries(catalogs.en))
        expect(blanks(catalogs[language][id]), `${language} ${id}`).toEqual(blanks(message));
    }
  });

  it("hold every id the code names, and the code names every id", () => {
    const named = [...code.matchAll(/["'`]((?:[a-z]+\.)*[a-zA-Z0-9]+)["'`]/g)].map(
      (m) => m[1] ?? "",
    );
    for (const id of [...code.matchAll(/\bt\(\s*"([\w.]+)"/g)].map((m) => m[1] ?? ""))
      expect(catalogs.en, id).toHaveProperty([id]);
    for (const id of [...code.matchAll(/"(reason\.\w+|error\.\w+)"/g)].map((m) => m[1] ?? ""))
      expect(catalogs.en, id).toHaveProperty([id]);
    const unread = ids.filter(
      (id) =>
        !BUILT.test(id) &&
        !/^image\.(picture|chart|object|video|drawing)$/.test(id) &&
        !named.includes(id),
    );
    expect(unread).toEqual([]);
  });
});

describe("the page in another language", () => {
  const html = readFileSync(join(root, "ui/index.html"), "utf8")
    .replace(/^[\s\S]*<body>/i, "")
    .replace(/<script[\s\S]*$/i, "");

  it("shows German, and follows a change to Japanese without losing what was typed", async () => {
    document.body.innerHTML = html;
    const de = await words("de");
    const view = createView(document, de);
    const label = (id: string) => document.getElementById(id)?.textContent;
    expect(label("find-open")).toBe(catalogs.de["toolbar.find"]);
    expect(label("doc-name")).toBe(catalogs.de["header.none"]);
    expect(document.title).toBe("Docs");
    const found = document.getElementById("find-text") as HTMLInputElement;
    found.value = "Bericht";
    await view.show({
      buffer: "b",
      path: "~/a.docx",
      name: "a.docx",
      size: 3000,
      doc: {
        kind: "details",
        format: "docx",
        formatName: "Word document",
        reason: { id: "reason.encrypted" },
      },
    });
    expect(document.getElementById("details-reason")?.textContent).toBe(
      catalogs.de["reason.encrypted"],
    );
    de.set("ja");
    await de.ready;
    expect(label("find-open")).toBe(catalogs.ja["toolbar.find"]);
    expect(document.getElementById("details-reason")?.textContent).toBe(
      catalogs.ja["reason.encrypted"],
    );
    expect(document.getElementById("status")?.textContent).toBe(catalogs.ja["reason.encrypted"]);
    expect(label("doc-format")).toBe(catalogs.ja["format.docx"]);
    expect(found.value).toBe("Bericht");
    expect(say("toolbar.find")).toBe(en.t("toolbar.find"));
  });
});
