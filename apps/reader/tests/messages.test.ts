// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { beforeEach, describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { createView } from "../ui/view.js";
import { cbz } from "./build/comics";
import { catalogs, disk, file, LANGUAGES, loadPage, mount, words } from "./harness";

const COMIC = file("~/Comics/issue.cbz");
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const text = (id: string, language: (typeof LANGUAGES)[number], params = {}) => {
  const entry = catalogs[language][id];
  const form = typeof entry === "string" ? entry : (entry?.other ?? "");
  return form.replace(/\{(\w+)\}/g, (_, name) => String((params as Record<string, unknown>)[name]));
};
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();

/** Every source file of the page's modules (not the vendored pdf.js). */
function sources(dir = join(import.meta.dirname, "../ui")): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "vendor" ? [] : sources(path);
    return /\.(js|html)$/.test(name) ? [readFileSync(path, "utf8")] : [];
  });
}

describe("the catalogs", () => {
  it("fit the messages schema, and every language has English's ids and parameters", () => {
    const schema = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../specs/app/v0/messages.schema.json"), "utf8"),
    );
    const validate = new Ajv2020({ strict: true }).compile(schema);
    for (const language of LANGUAGES) {
      expect(validate(catalogs[language]), `${language}: ${JSON.stringify(validate.errors)}`).toBe(
        true,
      );
      expect(Object.keys(catalogs[language])).toEqual(Object.keys(catalogs.en));
      for (const [id, message] of Object.entries(catalogs.en))
        expect(blanks(catalogs[language][id]), `${language} ${id}`).toEqual(blanks(message));
    }
  });

  it("hold every id the page reads, and nothing it does not", () => {
    const all = sources().join("\n");
    const literals = new Set([...all.matchAll(/["'`]([^"'`\n]+)["'`]/g)].map((m) => m[1]));
    const read = (pattern: RegExp) => [...all.matchAll(pattern)].map((m) => m[1] ?? "");
    const { surfaces = [], contributes } = JSON.parse(
      readFileSync(join(import.meta.dirname, "../app.json"), "utf8"),
    ) as AppManifest;
    const titles = [...surfaces, ...(contributes?.commands ?? [])].map((one) => one.titleMessage);
    const ids = [
      ...read(/\bt\(\s*"([^"]+)"/g),
      ...read(/data-(?:t|label|example|tip)="([^"]+)"/g),
      ...read(/code: "(\w+)"/g).map((code) => `why.${code}`),
      ...titles.filter((id): id is string => id !== undefined),
    ];
    expect(ids.length).toBeGreaterThan(100);
    for (const id of ids) expect(catalogs.en, id).toHaveProperty([id]);
    const unread = Object.keys(catalogs.en).filter(
      (id) =>
        !ids.includes(id) &&
        !literals.has(id) &&
        !(
          id.startsWith("fact.") && all.includes(`"${id.slice(5)[0]?.toUpperCase()}${id.slice(6)}"`)
        ) &&
        !(id.startsWith("why.") && literals.has(id.slice(4))),
    );
    expect(unread).toEqual([]);
  });
});

describe("the page in the desk's language", () => {
  beforeEach(() => loadPage(document));

  async function open(language: (typeof LANGUAGES)[number]) {
    const store: Record<string, unknown> = {};
    const mounted = await mount({
      language,
      handlers: disk({ [COMIC.path]: cbz() }, store),
      view: (app) =>
        createView(document, {
          moved: (at) => app()?.moved(at),
          zoomed: (zoom) => app()?.zoomed(zoom),
          bookmark: (at, label) => app()?.bookmark(at, label),
          note: (at, text) => app()?.note(at, text),
          forget: (kind, index) => app()?.forget(kind, index),
          unlock: (password) => app()?.unlock(password),
        }),
    });
    await mounted.host.command("desk.files.visit", COMIC);
    await mounted.settle();
    return mounted;
  }

  it("shows German when the desk speaks it, in the toolbar, the side panel and the status line", async () => {
    await open("de");
    expect(byId("find-toggle").textContent).toBe(text("find.open", "de"));
    expect(byId("bookmark").textContent).toBe(text("mark.bookmark", "de"));
    expect(byId("tab-notes").textContent).toBe(text("tab.notes", "de"));
    expect(byId("prev").getAttribute("aria-label")).toBe(text("nav.previousPage", "de"));
    expect(byId("zoom").getAttribute("aria-label")).toMatch(/^Zoom /);
    expect(byId("pages").children[0]?.getAttribute("aria-label")).toBe("Seite 1");
    expect(byId("status").textContent).toBe(
      text("opened.pages", "de", { name: "issue.cbz", format: "CBZ-Comic", count: 3 }),
    );
    expect(byId("status").textContent).not.toBe(
      words("opened.pages", { name: "issue.cbz", format: "CBZ comic", count: 3 }),
    );
  });

  it("follows a change of language without losing what the person typed or where they are", async () => {
    const { host, settle } = await open("en");
    expect(byId("find-toggle").textContent).toBe(words("find.open"));
    byId("add-note").click();
    const note = byId<HTMLTextAreaElement>("note-text");
    note.value = "Check the colours";
    const find = byId<HTMLInputElement>("find-text");
    find.value = "lantern";
    const page = byId<HTMLInputElement>("page");
    page.value = "2";
    page.dispatchEvent(new Event("change"));
    await settle();

    host.language("ja");
    await settle();
    expect(byId("find-toggle").textContent).toBe(text("find.open", "ja"));
    expect(byId("tab-contents").textContent).toBe(text("tab.contents", "ja"));
    expect(byId("note-label").textContent).toBe(text("note.on", "ja", { place: "1 ページ" }));
    expect(byId("pages").children[1]?.getAttribute("aria-label")).toBe("2 ページ");
    expect(byId("status").textContent).toBe(text("go.page", "ja", { n: 2, count: 3 }));
    expect(byId("zoom").getAttribute("aria-label")).toBe(
      text("zoom.label", "ja", { percent: byId("zoom").textContent }),
    );
    expect(byId("title").textContent).toBe("issue.cbz");
    expect(byId<HTMLTextAreaElement>("note-text")).toBe(note);
    expect(note.value).toBe("Check the colours");
    expect(find.value).toBe("lantern");
    expect(page.value).toBe("2");
  });
});
