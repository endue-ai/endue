// @vitest-environment jsdom
// The window speaks the desk's language, follows a change of it, and keeps what was typed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createStudio } from "../ui/studio.js";
import { catalogs, pageMessages, words } from "./words";

const idsRead = () => {
  const files = ["ui/index.html"];
  return files.map((f) => readFileSync(join(import.meta.dirname, "..", f), "utf8")).join("");
};

beforeEach(() => {
  const html = idsRead();
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function mount(language: "en" | "ko" | "ja" | "zh" | "fr" | "de") {
  const messages = pageMessages(language);
  const ctx = {
    messages,
    bridge: {
      call: async () => ({}),
      onEvent: () => () => {},
    },
    state: { get: () => ({}), set: () => {} },
    commands: { on: () => {}, run: async () => undefined },
  };
  createStudio(ctx as never, document);
  return messages;
}

describe("Git Studio's words", () => {
  it("shows the welcome page in Korean, then follows a change to German, keeping the typed path", () => {
    const messages = mount("ko");
    const field = () => document.querySelector(".welcome-field") as HTMLInputElement;
    expect(document.documentElement.lang).toBe("ko");
    expect(field().placeholder).toBe(words("welcome.path", undefined, "ko"));
    const open = words("welcome.open", undefined, "ko");
    expect(open).not.toBe(words("welcome.open"));
    expect(document.querySelector(".welcome")?.textContent).toContain(open);
    field().value = "/work/repo";
    messages.change("de");
    expect(document.documentElement.lang).toBe("de");
    expect(field().placeholder).toBe(words("welcome.path", undefined, "de"));
    expect(document.querySelector(".welcome")?.textContent).toContain(
      words("welcome.open", undefined, "de"),
    );
    expect(field().value).toBe("/work/repo");
    expect(document.querySelector("#sidebar")?.getAttribute("aria-label")).toBe(
      words("page.sidebar", undefined, "de"),
    );
  });

  it("has every language fit the English catalog, with the ids the pages read", () => {
    const ui = join(import.meta.dirname, "../ui");
    const source = ["studio", "view-chrome", "menus", "actions"]
      .map((f) => readFileSync(join(ui, `${f}.js`), "utf8"))
      .join("\n");
    const read = [...source.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1] as string);
    expect(read.length).toBeGreaterThan(50);
    for (const language of ["ko", "ja", "zh", "fr", "de"] as const) {
      for (const id of read) expect(catalogs[language], `${language} ${id}`).toHaveProperty([id]);
    }
  });
});
