// @vitest-environment jsdom
// The Status panel speaks the desk's language and follows a change of it while open: its heading,
// the drawers' titles and summaries, and the permissions' words, with the open drawer kept open.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { errorPanel } from "../../../packages/ui/src/index";
import { drawers } from "../ui/drawers.js";
import { label } from "../ui/words.js";
import { catalogs, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const apps = [
  {
    id: "example.notes",
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 1,
    manifest: {
      id: "example.notes",
      name: "Notes",
      permissions: [{ permission: "fs:read", paths: ["~/Notes"] }],
    },
  },
  {
    id: "example.quiet",
    status: "ready",
    enabled: false,
    builtIn: false,
    revision: 1,
    manifest: { name: "Quiet" },
  },
  {
    id: "example.broken",
    status: "failed",
    error: "entry is missing",
    enabled: true,
    builtIn: false,
    revision: 1,
    manifest: { name: "Broken" },
  },
];

beforeEach(() => {
  document.body.innerHTML =
    /<body>([\s\S]*)<\/body>/.exec(html)?.[1]?.replace(/<script[\s\S]*?<\/script>/g, "") ?? "";
});

async function mounted(language: "ko" | "de") {
  const host = createTestHost({
    appId: "endue.toolbar",
    language,
    messages: { folder: "messages", catalogs },
    handlers: { "app.list": () => ({ apps: apps as never }) },
  });
  const main = readFileSync(join(import.meta.dirname, "../ui/main.js"), "utf8").replace(
    /^import .*;\n/gm,
    "",
  );
  let ready: Promise<unknown> | undefined;
  new Function("defineUiApp", "drawers", "label", "errorPanel", main)(
    (app: Parameters<typeof defineUiApp>[0]) => {
      ready = defineUiApp(app, host.transport);
    },
    drawers,
    label,
    errorPanel,
  );
  await ready;
  for (let i = 0; i < 6; i++) await host.settle();
  return host;
}

const text = (selector: string) => document.querySelector(selector)?.textContent;

describe("the Status panel's language", () => {
  it("draws in the desk's language and again when it changes, keeping the open drawer", async () => {
    const host = await mounted("ko");
    const ko = sayIn("ko");
    expect(text("h1")).toBe(ko("title"));
    expect(document.title).toBe(ko("title"));
    expect(text("#drawer-apps .title")).toBe(ko("apps.title"));
    const summary = [
      ko("apps.on", { count: 1 }),
      ko("apps.off", { count: 1 }),
      ko("apps.failed", { count: 1 }),
    ].join(" · ");
    expect(text("#drawer-apps .summary")).toBe(summary);

    (document.getElementById("drawer-access") as HTMLElement).click();
    expect(text("#drawer-access-body")).toContain(ko("kind.fsRead"));

    host.language("de");
    for (let i = 0; i < 6; i++) await host.settle();
    const de = sayIn("de");
    expect(text("h1")).toBe(de("title"));
    expect(text("#drawer-access .title")).toBe(de("access.title"));
    expect(text("#drawer-access .summary")).toBe(de("access.count", { count: 1 }));
    expect(document.getElementById("drawer-access")?.getAttribute("aria-expanded")).toBe("true");
    expect(text("#drawer-access-body")).toContain(de("kind.fsRead"));
    expect(text("#drawer-access-body")).toContain(de("access.note"));
  });
});
