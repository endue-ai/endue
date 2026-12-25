// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { byteSource, defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { MessageCatalog } from "../../../packages/bridge/src/index";
import { mountStudio } from "../ui/studio.js";

const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"] as const;
const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [
    language,
    JSON.parse(readFileSync(join(import.meta.dirname, `../messages/${language}.json`), "utf8")),
  ]),
) as Record<(typeof LANGUAGES)[number], MessageCatalog>;
const text = (language: (typeof LANGUAGES)[number], id: string) => catalogs[language][id] as string;
const blanks = (message: unknown) =>
  [...new Set(JSON.stringify(message).match(/\{\w+\}/g) ?? [])].sort();
const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const byId = (id: string) => document.getElementById(id) as HTMLElement;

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
  it("is worded in Japanese, and follows a change to English with typed text kept", async () => {
    document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
    const host = createTestHost({
      appId: "endue.image-studio",
      language: "ja",
      messages: { folder: "messages", catalogs },
      handlers: { "dialog.open": () => ({ cancelled: false, paths: ["not-absolute.png"] }) },
    });
    await defineUiApp(
      {
        mount: (ctx) =>
          mountStudio(ctx, {
            byteSource: byteSource as never,
            startWorker: (() => {
              throw new Error("no worker");
            }) as never,
          }),
      },
      host.transport,
    );
    for (let i = 0; i < 4; i++) await host.settle();
    expect(byId("open").textContent).toBe(text("ja", "open"));
    expect(byId("tools").getAttribute("aria-label")).toBe(text("ja", "tools.label"));

    // Typed into a field, then a failure shown in the banner.
    const radius = byId("brush-radius") as HTMLInputElement;
    radius.value = "40";
    byId("open").click();
    for (let i = 0; i < 4; i++) await host.settle();
    expect(byId("error").hidden).toBe(false);
    expect(byId("error").textContent).toBe(
      text("ja", "error.open") + text("ja", "error.exactPath"),
    );

    host.language("en");
    for (let i = 0; i < 4; i++) await host.settle();
    expect(byId("open").textContent).toBe(text("en", "open"));
    expect(byId("error").textContent).toBe(
      text("en", "error.open") + text("en", "error.exactPath"),
    );
    expect(radius.value).toBe("40");
  });
});
