// @vitest-environment jsdom
// The Computer page speaks the desk's language and follows a change of it while open: the fixed
// words, the permission rows, the status line, and what was typed in the app field stays.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { createComputer } from "../ui/app.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { computerHandlers } from "./harness";
import { catalogs, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");

async function open(language: "ko" | "de") {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  const host = createTestHost({
    appId: "endue.computer",
    language,
    messages: { folder: "messages", catalogs },
    handlers: computerHandlers([], {
      "computer.permissions.status": () => ({
        accessibility: true,
        screenRecording: false,
        bundleId: "ai.endue.desktop",
        stopped: true,
      }),
    }),
  });
  let app: ReturnType<typeof createComputer> | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        const { t, onChange } = ctx.messages;
        const view = createView(
          document,
          {
            ask: () => {},
            openSettings: () => {},
            stop: () => void app?.page.stop(),
            resume: () => {},
            addApp: () => {},
            removeApp: () => {},
            refresh: () => {},
            keepTo: () => {},
            check: () => {},
            find: () => {},
            close: () => {},
          },
          t,
          ctx.messages.language,
        );
        label(document, t);
        onChange(() => label(document, t));
        app = createComputer(ctx as never, view);
        await app.ready;
      },
    },
    host.transport,
  );
  const settle = async () => {
    for (let i = 0; i < 6; i++) await host.settle();
  };
  await settle();
  return { host, settle, app: app as NonNullable<typeof app> };
}

const text = (id: string) => document.getElementById(id)?.textContent;

describe("the Computer page's language", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("draws the page in the desk's language and again when it changes", async () => {
    const m = await open("ko");
    const ko = sayIn("ko");
    expect(text("os-title")).toBe(ko("os.title"));
    expect(text("refresh")).toBe(ko("os.refresh"));
    expect(text("message")).toBe(ko("os.bundle", { bundle: "ai.endue.desktop" }));
    expect(text("stopped-text")).toBe(ko("stopped.on"));
    expect(text("apps")).toBe(ko("apps.every"));
    expect(document.querySelector("#permissions .desk-list-title")?.textContent).toBe(
      ko("perm.accessibility"),
    );
    const field = document.getElementById("new-app") as HTMLInputElement;
    expect(field.getAttribute("placeholder")).toBe(ko("apps.example"));
    expect(document.title).toBe(ko("title"));

    field.value = "com.apple.No";
    await m.app.page.stop();
    expect(text("status")).toBe(ko("done.stopped"));

    m.host.language("de");
    await m.settle();
    const de = sayIn("de");
    expect(text("os-title")).toBe(de("os.title"));
    expect(text("stopped-text")).toBe(de("stopped.on"));
    expect(text("status")).toBe(de("done.stopped"));
    expect(text("resume")).toBe(de("resume"));
    expect(document.querySelector("#permissions .desk-list-title")?.textContent).toBe(
      de("perm.accessibility"),
    );
    expect(field.getAttribute("placeholder")).toBe(de("apps.example"));
    expect(field.getAttribute("aria-label")).toBe(de("apps.label"));
    expect(field.value).toBe("com.apple.No");
    expect(document.title).toBe(de("title"));
  });

  it("says an act and the banner in the person's language, and again after a change", async () => {
    const m = await open("ko");
    m.host.emit({
      event: "computer.activity",
      data: {
        caller: "endue.computer",
        agent: "eris",
        action: "type",
        app: "Notes",
        state: "failed",
      } as never,
    });
    await m.settle();
    const ko = sayIn("ko");
    expect(text("live-title")).toBe(ko("banner.using", { who: "Eris" }));
    expect(text("live-detail")).toBe(ko("banner.failedIn", { what: "type", app: "Notes" }));
    expect(document.querySelector("#recent li")?.textContent).toContain(
      ko("recent.rowIn", { who: "Eris", what: "type", app: "Notes" }),
    );
    expect(text("recent")).toContain(ko("recent.failed"));
    m.host.language("de");
    await m.settle();
    const de = sayIn("de");
    expect(text("live-title")).toBe(de("banner.using", { who: "Eris" }));
    expect(text("live-detail")).toBe(de("banner.failedIn", { what: "type", app: "Notes" }));
    expect(text("recent")).toContain(de("recent.failed"));
    m.host.emit({
      event: "computer.activity",
      data: {
        caller: "endue.computer",
        agent: "eris",
        action: 'type "hi"',
        app: "Notes",
        state: "done",
      } as never,
    });
    await m.settle();
    const typed = de("act.type", { text: '"hi"' });
    expect(text("live-detail")).toBe(de("banner.didIn", { what: typed, app: "Notes" }));
    expect(text("recent")).toContain(
      de("recent.rowIn", { who: "Eris", what: typed, app: "Notes" }),
    );
  });
});
