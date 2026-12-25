// @vitest-environment jsdom
// The Apps list speaks the desk's language and follows a change of it while open: its label, its
// status line, a row's note and a failure with its Try again button, with the boxes' state kept.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { defineUiApp } from "../../../packages/app-sdk/src/index";
import { createTestHost } from "../../../packages/app-sdk/src/testing/index";
import { StubError } from "../../../packages/bridge/src/index";
import { showStatus } from "../../../packages/ui/src/index";
import { row, status, toggleFailure } from "../ui/rows.js";
import { label } from "../ui/words.js";
import { catalogs, sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const apps = [
  {
    id: "endue.sidebar",
    status: "ready",
    enabled: true,
    builtIn: true,
    revision: 1,
    manifest: { name: "Apps" },
  },
  {
    id: "example.notes",
    status: "ready",
    enabled: true,
    builtIn: false,
    revision: 1,
    manifest: { name: "Notes" },
  },
  {
    id: "example.quiet",
    status: "ready",
    enabled: false,
    heldOff: "safe-mode",
    builtIn: false,
    revision: 1,
    manifest: { name: "Quiet" },
  },
  {
    id: "example.broken",
    status: "failed",
    enabled: false,
    error: "no entry",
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
    appId: "endue.sidebar",
    language,
    messages: { folder: "messages", catalogs },
    handlers: {
      "app.list": () => ({ apps: apps as never }),
      "app.setEnabled": () => {
        throw new StubError("permission_denied", "no");
      },
    },
  });
  const main = readFileSync(join(import.meta.dirname, "../ui/main.js"), "utf8").replace(
    /^import .*;\n/gm,
    "",
  );
  let ready: Promise<unknown> | undefined;
  new Function("defineUiApp", "showStatus", "row", "statusText", "toggleFailure", "label", main)(
    (app: Parameters<typeof defineUiApp>[0]) => {
      ready = defineUiApp(app, host.transport);
    },
    showStatus,
    row,
    status,
    toggleFailure,
    label,
  );
  await ready;
  for (let i = 0; i < 6; i++) await host.settle();
  return host;
}

const status$ = () => document.querySelector("[data-testid=status]") as HTMLElement;
const list$ = () => document.querySelector("[data-testid=apps]") as HTMLElement;

describe("the Apps list's language", () => {
  it("draws in the desk's language and again when it changes", async () => {
    const host = await mounted("ko");
    expect(list$().getAttribute("aria-label")).toBe(sayIn("ko")("list.label"));
    expect(document.title).toBe(sayIn("ko")("title"));
    expect(status$().textContent).toBe(sayIn("ko")("status", { count: 4, key: "Ctrl+Shift+X" }));
    expect(list$().textContent).toContain(sayIn("ko")("hold.safeMode"));
    expect(list$().textContent).toContain(sayIn("ko")("load.failed"));

    host.language("de");
    for (let i = 0; i < 6; i++) await host.settle();
    expect(list$().getAttribute("aria-label")).toBe(sayIn("de")("list.label"));
    expect(status$().textContent).toBe(sayIn("de")("status", { count: 4, key: "Ctrl+Shift+X" }));
    expect(list$().textContent).toContain(sayIn("de")("hold.safeMode"));
  });

  it("says a failed toggle and its Try again button in the language, and keeps them on a change", async () => {
    const host = await mounted("ko");
    const box = list$().querySelectorAll("input")[1] as HTMLInputElement;
    box.click();
    for (let i = 0; i < 6; i++) await host.settle();
    expect(status$().textContent).toContain(sayIn("ko")("toggle.off", { name: "Notes" }));
    expect(status$().querySelector("button")?.textContent).toBe("다시 시도");

    host.language("de");
    for (let i = 0; i < 6; i++) await host.settle();
    expect(status$().textContent).toContain(sayIn("de")("toggle.off", { name: "Notes" }));
    expect(status$().querySelector("button")?.textContent).toBe("Erneut versuchen");
    expect((list$().querySelectorAll("input")[1] as HTMLInputElement).checked).toBe(true);

    // Put away, it stays away: the line counts the apps again.
    status$().querySelector<HTMLButtonElement>(".desk-error-close")?.click();
    expect(status$().textContent).toBe(sayIn("de")("status", { count: 4, key: "Ctrl+Shift+X" }));
  });
});
