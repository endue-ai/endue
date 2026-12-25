// @vitest-environment jsdom
// The page speaks the desk's language and follows a change of it, with the file, the selection and
// the find field as they were.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { defineUiApp, keepFiles, readBytes } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { messageText } from "../../../packages/bridge/src/index";
import { defineElements } from "../../../packages/ui/src/elements/index";
import { openBook } from "../ui/book.js";
import { createSheets } from "../ui/sheets.js";
import { createView } from "../ui/view.js";
import { catalogs, disk, en, file, fixture, hostMessages } from "./harness";

defineElements();

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const A = file("~/Documents/cities.csv");
const byId = (id: string) => document.getElementById(id) as HTMLElement;
const say = (language: "de" | "ko", id: string, params?: Record<string, string | number>) =>
  messageText(catalogs, language, id, params);
const opened = { name: "cities.csv", count: 1 };

afterEach(() => document.body.replaceChildren());

it("shows its words in the desk's language and draws them again when it changes", async () => {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  for (const script of parsed.querySelectorAll("script")) script.remove();
  document.body.replaceWith(document.importNode(parsed.body, true));
  const host = createTestHost({
    appId: "endue.sheets",
    language: "de",
    handlers: {
      "init.get": () => ({ profile: "default", settings: {} }),
      ...disk({ [A.path]: fixture("crlf-bom-quotes.csv") }),
    },
    commands: { "desk.files.changed": () => "", "desk.buffers.update": () => ({}) },
    messages: hostMessages,
  });
  await defineUiApp(
    {
      async mount(ctx) {
        await ctx.messages.ready;
        const view = createView(document, undefined, ctx.messages);
        createSheets(ctx, view, { read: readBytes, open: openBook, keepFiles });
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 4; i++) await host.settle();
  };
  await settle();
  const tier = () =>
    document.querySelector("desk-edit-tier")?.shadowRoot?.querySelector(".label")?.textContent;

  expect(byId("book-name").textContent).toBe(say("de", "book.none"));
  expect(byId("open-file").textContent).toBe(say("de", "empty.open"));
  expect(document.title).toBe(say("de", "title"));
  expect(byId("find-next").getAttribute("aria-label")).toBe(say("de", "find.next"));

  await host.command("desk.files.visit", A);
  expect(byId("status").textContent).toBe(say("de", "summary.opened", opened));
  expect(byId("status").textContent).not.toBe(en("summary.opened", opened));
  expect(tier()).toContain(say("de", "tier.lossless"));
  (byId("find-text") as HTMLInputElement).value = "Seoul";

  host.language("ko");
  await settle();
  expect(byId("open-file").textContent).toBe(say("ko", "empty.open"));
  expect(byId("find-next").getAttribute("aria-label")).toBe(say("ko", "find.next"));
  expect(byId("status").textContent).toBe(say("ko", "summary.opened", opened));
  expect(tier()).toContain(say("ko", "tier.lossless"));
  expect(byId("book-name").textContent).toBe("cities.csv");
  expect((byId("find-text") as HTMLInputElement).value).toBe("Seoul");
});
