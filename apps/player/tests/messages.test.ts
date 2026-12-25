// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import type { AppManifest } from "../../../packages/bridge/src/index";
import { catalogs, file, fixture, LANGUAGES, words } from "./harness";
import { mountPage } from "./page";

const V = file("~/Movies/clip.mp4");
const FILES = { [V.path]: fixture("clip.mp4") };
const GRANTS = ["~/Movies/**"];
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
      ...read(/new (?:Said|Coded)\([^"]*?"([a-z][\w.]+)"/g),
      ...read(/"((?:error|say|why|row|subs|track|fact|format)\.[\w]+)"/g),
      ...read(/data-(?:t|label|alt|example|tip)="([^"]+)"/g),
      ...titles.filter((id): id is string => id !== undefined),
    ];
    expect(ids.length).toBeGreaterThan(80);
    for (const id of ids) expect(catalogs.en, id).toHaveProperty([id]);
    const unread = Object.keys(catalogs.en).filter(
      (id) =>
        !ids.includes(id) &&
        !literals.has(id) &&
        // The programs' sentences are worded by a code (words.js), a failed read by its bridge code.
        !(id.startsWith("why.") && literals.has(id.slice(4))) &&
        !(id.startsWith("error.read.") && literals.has(id.slice(11))),
    );
    expect(unread).toEqual([]);
  });
});

describe("the page in the desk's language", () => {
  const open = async (language: (typeof LANGUAGES)[number], page = {}) => {
    const mounted = await mountPage({ files: FILES, grants: GRANTS, language, ...page });
    await mounted.host.command("desk.files.visit", V);
    await mounted.settle();
    return mounted;
  };
  const withoutH264 = (page: Awaited<ReturnType<typeof mountPage>>) => {
    page.video.element.canPlayType = (type) => (/avc1|mp4a\.40/.test(type) ? "" : "maybe");
  };

  it("shows German when the desk speaks it: the transport, its labels and the empty window", async () => {
    const page = await mountPage({ files: FILES, grants: GRANTS, language: "de" });
    expect(byId("empty").textContent).toContain(text("empty.title", "de"));
    expect(byId("title").textContent).toBe(text("empty.heading", "de"));
    expect(byId("open-file").textContent).toBe(text("empty.open", "de"));
    await page.host.command("desk.files.visit", V);
    expect(byId("transport").getAttribute("aria-label")).toBe(text("transport.label", "de"));
    expect(byId("play").getAttribute("aria-label")).toBe(text("transport.play", "de"));
    expect(byId("loop").textContent).toBe(text("transport.loop", "de"));
    expect(byId("seek").getAttribute("aria-label")).toBe(text("transport.seek", "de"));
    expect(byId("title").textContent).not.toBe(words("empty.heading"));
  });

  it("follows a change of language: the labels, the details sentence and the status line, with the file kept", async () => {
    const page = await mountPage({ files: FILES, grants: GRANTS });
    withoutH264(page);
    await page.host.command("desk.files.visit", V);
    await page.settle();
    expect(byId("why").textContent).toBe(
      words("why.noDecoder", { codecs: "H.264", container: "MP4" }),
    );
    expect(byId("reveal").textContent).toBe(
      words("reveal.label", { manager: words("reveal.other") }),
    );

    page.host.language("ja");
    await page.settle();
    expect(byId("why").textContent).toBe(
      text("why.noDecoder", "ja", { codecs: "H.264", container: "MP4" }),
    );
    expect(byId("details-title").textContent).toBe(text("details.title", "ja"));
    expect(byId("reveal").textContent).toBe(
      text("reveal.label", "ja", { manager: text("reveal.other", "ja") }),
    );
    expect(byId("transport").getAttribute("aria-label")).toBe(text("transport.label", "ja"));
    expect(byId("detail").textContent).toContain("clip.mp4");
    expect(byId("detail").textContent).toContain("MP4");
  });

  it("words a play control and a status line in the language of the moment", async () => {
    const page = await open("en");
    expect(byId("play").getAttribute("aria-label")).toBe(words("transport.play"));
    page.host.language("fr");
    await page.settle();
    expect(byId("play").getAttribute("aria-label")).toBe(text("transport.play", "fr"));
    expect(byId<HTMLSelectElement>("subs").options[0]?.text).toBe(text("subs.off", "fr"));
  });
});
