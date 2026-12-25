// @vitest-environment jsdom
// The Computer page's apps (ADR 0123) as the person sees them: each chosen app with its icon and name,
// the field that finds more by name, the apps it offers with one Add each, Return adding the first,
// Escape emptying it; what was done lately with each app's icon and a run of one act as one row.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { createComputer } from "../ui/app.js";
import { REST } from "../ui/apps-view.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { type Call, computerHandlers, partly } from "./harness";
import { catalogs, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const notes = { name: "Notes", bundleId: "com.apple.Notes", running: false };

async function open(settings: Record<string, unknown> = {}) {
  document.body.innerHTML = /<body>([\s\S]*)<script/.exec(html)?.[1] ?? "";
  const calls: Call[] = [];
  const found = partly({
    "computer.apps.installed": ({ name }: { name: string }) => ({
      apps: name.startsWith("no") ? [notes] : [],
    }),
  });
  const host = createTestHost({
    appId: "endue.computer",
    language: "ko",
    messages: { folder: "messages", catalogs },
    handlers: computerHandlers(calls, found),
    settings,
  });
  let app: ReturnType<typeof createComputer> | undefined;
  defineUiApp(
    {
      async mount(ctx) {
        const { t } = ctx.messages;
        const page = () => (app as NonNullable<typeof app>).page;
        const view = createView(
          document,
          {
            ask: () => {},
            openSettings: () => {},
            stop: () => {},
            resume: () => {},
            refresh: () => {},
            keepTo: () => {},
            check: () => {},
            find: (words) => void page().find(words),
            close: () => page().close(),
            addApp: (id) => void page().addApp(id),
            removeApp: (id) => void page().removeApp(id),
          },
          t,
          ctx.messages.language,
        );
        label(document, t);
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
  return { host, settle, calls };
}

const field = () => document.getElementById("new-app") as HTMLInputElement;
const rows = (id: string) => [...document.querySelectorAll(`#${id} li`)] as HTMLElement[];
const ko = sayIn("ko");

describe("the Computer page's apps", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("shows a chosen app by its icon and name, its bundle id under it", async () => {
    await open({ apps: ["com.apple.Safari", "com.example.Gone"] });
    const [chosen, gone] = rows("apps");
    expect(chosen?.querySelector(".desk-list-title")?.textContent).toBe("Safari");
    expect(chosen?.querySelector(".desk-list-desc")?.textContent).toBe("com.apple.Safari");
    expect(chosen?.querySelector("img.app-icon")?.getAttribute("src")).toBe(
      "data:image/png;base64,icon-of-com.apple.Safari",
    );
    expect(chosen?.querySelector("button")?.getAttribute("aria-label")).toBe(
      ko("apps.removeLabel", { id: "Safari" }),
    );
    // An app the desk finds no more keeps its id and the page's own mark.
    expect(gone?.querySelector(".desk-list-title")?.textContent).toBe("com.example.Gone");
    expect(gone?.querySelector("desk-icon")?.getAttribute("name")).toBe("monitor");
  });

  it("offers the running apps when the field is entered, and adds one with its button", async () => {
    const { host, settle } = await open();
    expect(document.getElementById("offered")?.hidden).toBe(true);
    field().dispatchEvent(new Event("focus"));
    await settle();
    expect(document.getElementById("offered-title")?.textContent).toBe(ko("apps.runningNow"));
    const offered = rows("offered");
    expect(offered.map((r) => r.querySelector(".desk-list-title")?.textContent)).toEqual([
      "Safari",
      "TextEdit",
    ]);
    offered[1]?.querySelector("button")?.click();
    await settle();
    expect(host.settings.apps).toEqual(["com.apple.TextEdit"]);
    expect(rows("offered").map((r) => r.querySelector(".desk-list-title")?.textContent)).toEqual([
      "Safari",
    ]);
  });

  it("finds an app by the words typed, adds the first with Return, and Escape empties the field", async () => {
    const { host, settle } = await open();
    field().value = "no";
    field().dispatchEvent(new Event("input"));
    await new Promise((resolve) => setTimeout(resolve, REST + 20));
    await settle();
    expect(document.getElementById("offered-title")?.textContent).toBe(
      ko("apps.found", { count: 1 }),
    );
    document.getElementById("app-form")?.dispatchEvent(new Event("submit", { cancelable: true }));
    await settle();
    expect(host.settings.apps).toEqual(["com.apple.Notes"]);
    field().value = "zzz";
    field().dispatchEvent(new Event("input"));
    await new Promise((resolve) => setTimeout(resolve, REST + 20));
    await settle();
    expect(document.getElementById("offered-title")?.textContent).toBe(
      ko("apps.none", { app: "zzz" }),
    );
    field().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await settle();
    expect(field().value).toBe("");
    expect(document.getElementById("offered-title")?.hidden).toBe(true);
  });

  it("lists a run of the same act once, with the app's icon and how many times", async () => {
    const { host, settle } = await open();
    const act = { caller: "endue.computer", agent: "eris", action: 'type "hi"', app: "Safari" };
    for (let i = 0; i < 3; i++)
      host.emit({ event: "computer.activity", data: { ...act, state: "done" } as never });
    await settle();
    const lately = rows("recent");
    expect(lately).toHaveLength(1);
    expect(lately[0]?.querySelector("img.app-icon")?.getAttribute("src")).toBe(
      "data:image/png;base64,icon-of-com.apple.Safari",
    );
    expect(lately[0]?.textContent).toContain(ko("times.count", { count: 3 }));
  });
});
