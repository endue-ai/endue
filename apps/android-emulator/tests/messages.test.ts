// @vitest-environment jsdom
// The words: the catalogs hold every id the code reads, and the page shows the desk's language and
// follows a change of it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { Language, MessageCatalog } from "../../../packages/bridge/src/index";
import { mountPage } from "../ui/page.js";

const app = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(app, path), "utf8");
const catalog = (language: string): MessageCatalog => JSON.parse(read(`messages/${language}.json`));
const en = catalog("en");
const LANGUAGES = ["ko", "ja", "zh", "fr", "de"] as const;

it("the catalogs hold every id the page, the modules and the manifest read", () => {
  const sources = [read("ui/index.html"), read("app.json")];
  for (const name of readdirSync(join(app, "ui")).filter((n) => n.endsWith(".js")))
    sources.push(read(`ui/${name}`));
  const text = sources.join("\n");
  const ids = new Set<string>();
  for (const match of text.matchAll(/\b(?:t|note|Failure)\(\s*"([\w.]+)"/g))
    ids.add(match[1] ?? "");
  for (const match of text.matchAll(/data-(?:t|label|example)="([\w.]+)"/g))
    ids.add(match[1] ?? "");
  for (const match of text.matchAll(/"titleMessage": "([\w.]+)"/g)) ids.add(match[1] ?? "");
  for (const match of text.matchAll(/"((?:error|status)\.[\w.]+)"/g)) ids.add(match[1] ?? "");
  for (const match of text.matchAll(/`((?:preset|step|error\.listed)\.)\$\{/g))
    for (const id of Object.keys(en)) if (id.startsWith(match[1] ?? "")) ids.add(id);
  for (const id of ids) expect(en, id).toHaveProperty([id]);
  for (const language of LANGUAGES) {
    expect(Object.keys(catalog(language)), language).toEqual(Object.keys(en));
  }
});

async function mount(language: Language) {
  const page = new DOMParser().parseFromString(read("ui/index.html"), "text/html");
  document.body.innerHTML = page.body.innerHTML;
  const catalogs = Object.fromEntries(
    ["en", ...LANGUAGES].map((one) => [one, catalog(one)]),
  ) as Partial<Record<Language, MessageCatalog>>;
  const host = createTestHost({
    appId: "endue.android-emulator",
    language,
    messages: { folder: "messages", catalogs },
    handlers: { "store.get": () => ({}) },
  });
  await defineUiApp({ mount: (ctx) => mountPage(ctx, document) }, host.transport);
  for (let i = 0; i < 6; i++) await host.settle();
  return host;
}

it("shows the desk's language and follows a change without losing what was typed", async () => {
  const host = await mount("de");
  const words = catalog("de");
  const text = (selector: string) => document.querySelector(selector)?.textContent;
  expect(text("#refresh")).toBe(words.refresh);
  expect(text("#connection")).toBe(words["status.hint"]);
  expect(text('[data-panel="apps"]')).toBe(words["tab.apps"]);
  expect(document.querySelector("#display")?.getAttribute("aria-label")).toBe(
    words["display.label"],
  );
  expect(document.querySelector('[name="battery"]')?.getAttribute("placeholder")).toBe(
    words["cond.unchanged"],
  );
  expect(text("#preset option:nth-child(2)")).toBe(words["preset.lowBattery"]);
  const name = document.querySelector<HTMLInputElement>('#save-preset [name="name"]');
  if (name) name.value = "Pendeln";

  host.language("ko");
  for (let i = 0; i < 6; i++) await host.settle();
  const korean = catalog("ko");
  expect(text("#refresh")).toBe(korean.refresh);
  expect(text("#connection")).toBe(korean["status.hint"]);
  expect(text("#preset option:nth-child(2)")).toBe(korean["preset.lowBattery"]);
  expect(text("#display-message")).toBe(korean["display.empty"]);
  expect(text("#connect")).toBe(korean["connect.connect"]);
  expect(name?.value).toBe("Pendeln");
  expect(document.title).toBe(korean.title);
});
