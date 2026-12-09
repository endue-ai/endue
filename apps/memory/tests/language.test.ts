// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import type { AppMessages } from "../../../packages/app-sdk/src/messages";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { createMemory } from "../ui/controller.js";
import { createView } from "../ui/view.js";
import { catalogs } from "./english";
import { fixture, memoryHandlers } from "./fixtures";

// The page on its own markup, drawn in Korean, and drawn again in German when the desk changes
// its language: what the person typed stays where it was typed.
const page = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = page.slice(page.indexOf("<body>") + 6, page.indexOf('<script type="module"'));
const say = (language: string, id: string) => catalogs[language]?.[id] as string;
const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

describe("the memory page in the desk's language", () => {
  it("shows Korean at first and follows a change to German, keeping what was typed", async () => {
    document.body.innerHTML = body;
    const host = createTestHost({
      appId: "endue.memory",
      handlers: memoryHandlers(fixture()),
      language: "ko",
      messages: { folder: "messages", catalogs: catalogs as never },
    });
    const noop = vi.fn();
    const holder: { app?: ReturnType<typeof createMemory>; messages?: AppMessages } = {};
    await defineUiApp(
      {
        async mount(ctx) {
          const view = createView(
            document,
            {
              filter: noop,
              search: noop,
              edit: (id) => holder.app?.edit(id),
              cancel: noop,
              save: noop,
              add: noop,
              forget: noop,
              forgetAll: noop,
            },
            ctx.messages,
          );
          await ctx.messages.ready;
          view.words();
          holder.app = createMemory(ctx, view, async () => false);
          ctx.messages.onChange(() => {
            view.words();
            void holder.app?.words();
          });
          holder.messages = ctx.messages;
          await holder.app.ready;
        },
      },
      host.transport,
    );
    await host.settle();
    expect(document.querySelector("h1")?.textContent).toBe(say("ko", "page.title"));
    expect(byId("search").placeholder).toBe(say("ko", "page.search"));
    expect(document.querySelector("[data-filter=fact]")?.textContent).toBe(
      say("ko", "filter.fact"),
    );

    const text = byId("new-fact");
    text.value = "차를 좋아함";
    const factRow = document.querySelector(".entry-fact") as HTMLElement;
    holder.app?.edit(factRow.dataset.id as string);
    await host.settle();
    const field = document.querySelector(".editor textarea") as HTMLTextAreaElement;
    field.value = "Am Nachmittag";
    field.setSelectionRange(3, 6);

    host.language("de");
    await holder.messages?.ready;
    await host.settle();
    expect(document.querySelector("h1")?.textContent).toBe(say("de", "page.title"));
    expect(document.querySelector("[data-filter=fact]")?.textContent).toBe(
      say("de", "filter.fact"),
    );
    expect(document.documentElement.lang).toBe("de");
    expect(byId("new-fact").value).toBe("차를 좋아함");
    const kept = document.querySelector(".editor textarea") as HTMLTextAreaElement;
    expect([kept.value, kept.selectionStart, kept.selectionEnd]).toEqual(["Am Nachmittag", 3, 6]);
  });
});
