// @vitest-environment jsdom
// The permissions app speaks the desk's language and follows a change of it while open: the cards on
// screen, the lists and the fixed words, without losing what the person typed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { createPermissions } from "../ui/controller.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { appInfo, grant, mount } from "./harness";
import { catalogs, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const body = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));

const core = () => ({
  "app.list": () => ({ apps: [appInfo("example.notes", "Notes", "ui")] }),
  "events.subscribe": () => ({ subscriptionId: "sub-1" }),
  "perm.list": () => ({
    grants: [
      grant("example.notes", "g1", { permission: "fs:read", paths: ["~/Notes/**"] }),
      grant("agent:mira", "g2", { permission: "fs:write", paths: ["/"] }, "always"),
    ],
  }),
  "perm.answer": () => ({}),
});

const prompt = {
  promptId: "p1",
  caller: "example.notes",
  permission: { permission: "net:fetch" as const, hosts: ["*.com"] },
  reason: "To fetch a feed",
  duration: "session" as const,
};

describe("the page's language", () => {
  it("words the cards and lists in the desk's language, and again when it changes", async () => {
    const m = await mount(core(), undefined, "ko");
    m.host.emit({ event: "perm.prompt", data: prompt });
    await m.settle();
    const ko = sayIn("ko");
    expect(m.view.prompts.at(-1)?.title).toBe(ko("prompt.title", { name: "Notes" }));
    expect(m.view.prompts.at(-1)?.warning).toBe(ko("warn.site", { host: ".com" }));
    expect(m.view.lists.at(-1)?.summary).toBe(ko("summary.held", { count: 2, callers: 2 }));
    expect(m.view.lists.at(-1)?.agents[0]?.caller.kind).toBe(ko("caller.agent"));

    m.host.language("de");
    await m.settle();
    const de = sayIn("de");
    expect(m.view.prompts.at(-1)?.title).toBe(de("prompt.title", { name: "Notes" }));
    expect(m.view.prompts.at(-1)?.warning).toBe(de("warn.site", { host: ".com" }));
    expect(m.view.lists.at(-1)?.summary).toBe(de("summary.held", { count: 2, callers: 2 }));
    expect(m.view.lists.at(-1)?.groups[0]?.grants[0]?.permission).toBe(de("perm.fsRead"));
  });

  it("says what was done in the person's language", async () => {
    const m = await mount(core(), undefined, "fr");
    m.host.emit({ event: "perm.prompt", data: prompt });
    await m.settle();
    await m.app.answer("always");
    await m.settle();
    const fr = sayIn("fr");
    expect(m.view.statuses.at(-1)).toBe(
      fr("status.allowed", {
        name: "Notes",
        what: fr("perm.netFetch"),
        duration: fr("duration.always"),
      }),
    );
  });

  it("draws the page again in the new language and keeps what was typed", async () => {
    document.body.innerHTML = body;
    const host = createTestHost({
      appId: "endue.permissions",
      language: "ko",
      handlers: core(),
      messages: { folder: "messages", catalogs },
    });
    await defineUiApp(
      {
        async mount(ctx) {
          await ctx.messages.ready;
          const { t, onChange } = ctx.messages;
          let app: ReturnType<typeof createPermissions> | undefined;
          const view = createView(
            document,
            {
              revoke: (id) => app?.revoke(id),
              allow: (key) => app?.allow(key),
              answer: (choice) => app?.answer(choice),
              key: (key) => app?.key(key) ?? false,
              close: () => app?.close(),
              dismiss: () => app?.dismiss(),
            },
            t,
          );
          label(document, t);
          app = createPermissions(ctx, view);
          onChange(() => {
            label(document, t);
            app?.speak();
          });
          await app.ready;
        },
      },
      host.transport,
    );
    for (let i = 0; i < 4; i++) await host.settle();
    const text = (id: string) => document.getElementById(id)?.textContent;
    const filter = document.getElementById("grants-filter") as HTMLInputElement;
    expect(text("grants-title")).toBe(sayIn("ko")("title"));
    expect(text("grants-summary")).toBe(sayIn("ko")("summary.held", { count: 2, callers: 2 }));
    filter.value = "notes";
    filter.dispatchEvent(new Event("input"));
    expect(filter.getAttribute("aria-label")).toBe(sayIn("ko")("filter.label"));

    host.language("ja");
    for (let i = 0; i < 4; i++) await host.settle();
    const ja = sayIn("ja");
    expect(text("grants-title")).toBe(ja("title"));
    expect(text("grants-close")).toBe(ja("close"));
    expect(filter.getAttribute("aria-label")).toBe(ja("filter.label"));
    expect(filter.getAttribute("placeholder")).toBe(ja("filter.example"));
    expect(filter.value).toBe("notes");
    expect(text("grants-summary")).toBe(ja("summary.held", { count: 2, callers: 2 }));
    expect(document.querySelector("#grants-groups .revoke")?.textContent).toBe(ja("grant.revoke"));
    expect(document.title).toBe(ja("title"));
  });
});
