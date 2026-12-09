// @vitest-environment jsdom
// The native palette window speaks the desk's language (ADR 0250): its frame's page finds its catalogs
// among the files the shell serves it, and hears each change.
import type { Language } from "@endue-ai/bridge";
import { beforeEach, expect, it, vi } from "vitest";
import { messagesFor } from "../../../packages/app-sdk/src/messages";
import { CATALOGS, KEPT_LANGUAGE, sendLanguageToPalette } from "./palette-language";

vi.mock("./host", () => ({ listen: vi.fn(async () => () => {}), invoke: vi.fn(async () => {}) }));

/** The palette window's host (palette.ts), and what it posts to its frame. */
async function paletteWindow() {
  document.body.innerHTML = '<div id="desk"></div>';
  vi.resetModules();
  await import("./palette");
  const win = document.querySelector("iframe")?.contentWindow;
  if (!win) throw new Error("The palette host made no frame");
  const posted: Array<{ type?: string; [field: string]: unknown }> = [];
  vi.spyOn(win, "postMessage").mockImplementation((message: unknown) => {
    posted.push(message as { type?: string });
  });
  return {
    hello: () =>
      window.dispatchEvent(
        new MessageEvent("message", { data: { type: "desk:hello" }, source: win }),
      ),
    of: (type: string) => posted.filter((message) => message.type === type),
  };
}

/** The main window's store, as far as its language goes. */
function mainWindow(lang: Language) {
  let state = { lang };
  let heard = () => {};
  return {
    get: () => state,
    watch: (_select: unknown, listener: () => void) => {
      heard = listener;
      return () => {
        heard = () => {};
      };
    },
    choose(next: Language) {
      state = { lang: next };
      heard();
    },
  };
}

beforeEach(() => localStorage.clear());

it("the frame starts in the language the main window keeps", async () => {
  sendLanguageToPalette(mainWindow("ko"));
  const palette = await paletteWindow();
  palette.hello();
  expect(palette.of("desk:init")).toEqual([
    { type: "desk:init", appId: "palette", language: "ko", messages: CATALOGS },
  ]);
});

it("with none kept yet, it starts in the system's", async () => {
  const palette = await paletteWindow();
  palette.hello();
  expect(palette.of("desk:init")).toEqual([expect.objectContaining({ language: "en" })]);
});

it("the frame hears each change, until the main window goes", async () => {
  const main = mainWindow("ko");
  const stop = sendLanguageToPalette(main);
  const palette = await paletteWindow();
  palette.hello();
  main.choose("de");
  expect(localStorage.getItem(KEPT_LANGUAGE)).toBe("de");
  // The browser tells every other window of the origin.
  window.dispatchEvent(new StorageEvent("storage", { key: KEPT_LANGUAGE, newValue: "de" }));
  window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "fr" }));
  expect(palette.of("desk:language")).toEqual([{ type: "desk:language", language: "de" }]);
  stop();
  main.choose("fr");
  expect(localStorage.getItem(KEPT_LANGUAGE)).toBe("de");
});

it("its catalogs are at the address the shell serves them at", async () => {
  const asked: string[] = [];
  await messagesFor({
    language: "ko",
    folder: CATALOGS,
    load: async (path) => {
      // As the SDK's window transport asks for a catalog of the app `palette`.
      asked.push(new URL(`/palette/${path}`, "http://localhost/_desk/palette/index.html").pathname);
      return {};
    },
  }).ready;
  expect(asked).toEqual(["/_desk/palette/messages/en.json", "/_desk/palette/messages/ko.json"]);
});
