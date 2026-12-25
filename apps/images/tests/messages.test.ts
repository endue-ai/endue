// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { beforeEach, describe, expect, it } from "vitest";
import { createView } from "../ui/view.js";
import { catalogs, disk, fixture, image, LANGUAGES, mount, words } from "./harness";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const ja = (id: string, params: Record<string, string | number> = {}) => {
  const entry = catalogs.ja[id];
  const form = typeof entry === "string" ? entry : (entry?.other ?? "");
  return form.replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
};

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
});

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
});

describe("the page in the desk's language", () => {
  it("words a file it cannot show in Japanese, and follows a change to English", async () => {
    const PATH = "~/Pictures/a.heic";
    const mounted = await mount({
      handlers: disk({ [PATH]: fixture("exif.heic") }),
      language: "ja",
      view: (app) =>
        createView(
          document,
          (action: string, ...args: unknown[]) =>
            (app() as unknown as Record<string, (...a: unknown[]) => unknown> | undefined)?.[
              action
            ]?.(...args),
          { measure: () => ({ width: 800, height: 600 }), paint: () => {} },
        ),
    });
    await mounted.host.command("desk.files.visit", image(PATH));
    await mounted.settle();
    expect(byId("zoom-in").getAttribute("aria-label")).toBe(ja("zoomIn.label"));
    (document.querySelector("#pane-a img.media") as HTMLImageElement).dispatchEvent(
      new Event("error"),
    );
    const reason = () => document.querySelector("#pane-a .notice .reason")?.textContent;
    expect(reason()).toBe(ja("reason.webviewMissing", { format: "HEIC" }));
    expect(document.querySelector("#pane-a .notice")?.textContent).toContain(ja("row.fileSize"));

    mounted.host.language("en");
    await mounted.settle();
    expect(reason()).toBe(words("reason.webviewMissing", { format: "HEIC" }));
    expect(document.querySelector("#pane-a .notice h2")?.textContent).toBe("a.heic");
    expect(byId("zoom-in").getAttribute("aria-label")).toBe(words("zoomIn.label"));
    expect(document.querySelector("#pane-a .notice")?.textContent).toContain("File size");
  });
});
