// @vitest-environment jsdom
// The words: the catalogs hold every id the page, the modules and the manifest read, and the page
// shows the desk's language and follows a change of it without losing what was typed or selected.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import type { Language, MessageCatalog } from "../../../packages/bridge/src/index";
import { createExplorer } from "../ui/explorer.js";
import { createView } from "../ui/view.js";
import { useMessages } from "../ui/words.js";
import { DOCS, disk, sample } from "./harness";

const app = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(app, path), "utf8");
const catalog = (language: string): MessageCatalog => JSON.parse(read(`messages/${language}.json`));
const en = catalog("en");
const OTHERS = ["ko", "ja", "zh", "fr", "de"] as const;

it("the catalogs hold every id the page, the modules and the manifest read", () => {
  const sources = [read("ui/index.html"), read("app.json")];
  for (const name of readdirSync(join(app, "ui")).filter((n) => n.endsWith(".js")))
    sources.push(read(`ui/${name}`));
  const text = sources.join("\n");
  const ids = new Set<string>();
  for (const match of text.matchAll(/\b(?:t|note|Failure)\(\s*["`]([\w.${}]+)["`]/g)) {
    const id = match[1] ?? "";
    if (!id.includes("$")) ids.add(id);
    else
      for (const known of Object.keys(en))
        if (known.startsWith(id.split("$")[0] ?? "")) ids.add(known);
  }
  for (const match of text.matchAll(/data-(?:t|label|title|example)="([\w.]+)"/g))
    ids.add(match[1] ?? "");
  for (const match of text.matchAll(/"titleMessage": "([\w.]+)"/g)) ids.add(match[1] ?? "");
  // An id kept in a table or a variable until it is drawn.
  for (const match of text.matchAll(/"([\w.]+)"/g))
    if (match[1] && match[1] in en) ids.add(match[1]);
  expect(ids.size).toBeGreaterThan(100);
  for (const id of ids) expect(en, id).toHaveProperty([id]);
  // And nothing the code never reads, but for what it builds from a word.
  const built =
    /^(fs\.(denied|failed|why)|error\.badName|edit\.new|reason\..+To|drop\.(denied|unsupported|failed)|said\..+\.drop|provider)\./;
  const spare = Object.keys(en).filter((id) => !ids.has(id) && !built.test(id));
  expect(spare).toEqual([]);
  for (const language of OTHERS)
    expect(Object.keys(catalog(language)), language).toEqual(Object.keys(en));
});

it("shows the desk's language and follows a change without losing the selection, the typed filter or the scroll", async () => {
  document.body.innerHTML = read("ui/index.html").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "");
  const catalogs = Object.fromEntries(
    ["en", ...OTHERS].map((one) => [one, catalog(one)]),
  ) as Partial<Record<Language, MessageCatalog>>;
  const host = createTestHost({
    appId: "endue.explorer",
    language: "de",
    messages: { folder: "messages", catalogs },
    handlers: {
      ...disk(sample()),
      "store.get": () => ({}),
      "store.set": () => ({}),
      "init.get": () => ({ profile: "default", settings: {} }),
    },
    commands: { "desk.files.open": () => "opened" },
    settings: { page: 2 },
  });
  let explorer: ReturnType<typeof createExplorer> | undefined;
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        useMessages(ctx.messages);
        const view = createView(document, {
          select: (id: string) => explorer?.select(id),
          activate: (id: string) => explorer?.activate(id),
          pick: (id: string, mods: { shift: boolean; mod: boolean }) => explorer?.pick(id, mods),
          key: (name: string) => explorer?.key(name),
          type: () => false,
          togglePreview: () => {},
          addFolder: () => {},
          newFile: () => {},
          refresh: () => {},
          toggleHidden: () => {},
          find: {
            filter: (query: string) => explorer?.filter(query),
            below: () => {},
            stop: () => {},
            close: () => explorer?.closeFind(),
            openFound: () => {},
            revealFound: () => {},
          },
        });
        explorer = createExplorer(ctx, view, { debounceMs: 0 });
        await explorer.start();
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 8; i++) await host.settle();
  };
  await settle();
  const de = catalog("de");
  const text = (selector: string) => document.querySelector(selector)?.textContent;
  const attribute = (selector: string, name: string) =>
    document.querySelector(selector)?.getAttribute(name);
  expect(text("#title")).toBe(de.heading);
  expect(attribute("#refresh", "aria-label")).toBe(de["tool.refresh"]);
  expect(attribute("#toggle-hidden", "title")).toBe(de["tool.showDotfiles"]);
  expect(text("#empty")).toBe(de["empty.nothing"]);
  const rows = () => [...document.querySelectorAll<HTMLElement>("[role=treeitem]")];
  expect(rows().at(-1)?.textContent).toContain("3");
  expect(rows().at(-1)?.textContent).toContain("weitere zeigen");
  // A filter typed, the tree scrolled, two rows selected.
  await explorer?.command("endue.explorer.find", {});
  const query = document.querySelector<HTMLInputElement>("#find-query");
  if (query) query.value = "Wor";
  const tree = document.querySelector<HTMLElement>("#tree");
  if (tree) tree.scrollTop = 7;
  explorer?.select(`${DOCS}/Work`);
  explorer?.pick(`${DOCS}/a2.md`, { mod: true });
  await settle();
  expect(text("#status")).toBe("2 ausgewählt");

  host.language("ja");
  await settle();
  const ja = catalog("ja");
  expect(text("#title")).toBe(ja.heading);
  expect(document.title).toBe(ja.title);
  expect(attribute("#refresh", "aria-label")).toBe(ja["tool.refresh"]);
  expect(attribute("#toggle-hidden", "title")).toBe(ja["tool.showDotfiles"]);
  expect(attribute("#find-query", "placeholder")).toBe(ja["find.example"]);
  expect(text("#status")).toBe("2 件を選択中");
  expect(rows().at(-1)?.textContent).toContain("さらに");
  expect(query?.value).toBe("Wor");
  expect(tree?.scrollTop).toBe(7);
  expect(rows().filter((row) => row.getAttribute("aria-selected") === "true")).toHaveLength(2);
});
