// @vitest-environment jsdom
// Git Studio and Git open each other: Git Studio's header holds "Open Git", which runs the desk's
// desk.apps.open; a failure is said over the status bar and the window stays as it was.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Language } from "../../../packages/bridge/src/index";
import { createStudio } from "../ui/studio.js";
import { pageMessages, words } from "./words";

beforeEach(() => {
  const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? "";
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

/** The window with no repository open, and the desk's commands as `run`. */
function mount(run: (id: string, args?: unknown) => Promise<unknown>, language: Language = "en") {
  const ctx = {
    messages: pageMessages(language),
    bridge: { call: async () => ({}), onEvent: () => () => {} },
    state: { get: () => ({}), set: () => {} },
    commands: { on: () => {}, run },
  };
  return createStudio(ctx as never, document);
}

/** The button with these words among a header's actions. */
function headerButton(header: string, name: string): HTMLButtonElement {
  const actions = document.querySelector(`${header} .desk-header-actions`);
  const found = [...(actions?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === name,
  );
  if (!found) throw new Error(`${header} has no button named ${name}`);
  return found;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// The toolbar is the header while a repository is open, the welcome page's header while none is.
describe.each(["#toolbar", ".welcome-head"])("Git Studio's header (%s)", (header) => {
  it("opens Git from the header", async () => {
    const run = vi.fn(async (_id: string, _args?: unknown) => ({ opened: true }));
    mount(run);
    expect(words("pair.open")).toBe("Open Git");
    const button = headerButton(header, "Open Git");
    expect(button.type).toBe("button");
    expect(button.disabled).toBe(false);
    expect(button.classList).toContain("desk-btn");
    expect(button.classList).toContain("desk-btn-quiet");
    button.click();
    await settle();
    expect(run.mock.calls.filter(([id]) => id === "desk.apps.open")).toEqual([
      ["desk.apps.open", { app: "endue.git" }],
    ]);
    expect(document.querySelector("#notice")?.childElementCount).toBe(0);
  });

  it("says why Git did not open", async () => {
    const run = vi.fn(async (_id: string, _args?: unknown) => {
      throw new Error("Git is turned off");
    });
    const { app } = mount(run);
    const before = { ...app.get() };
    const welcome = document.querySelector("#welcome")?.innerHTML;
    headerButton(header, words("pair.open")).click();
    await settle();
    expect(run).toHaveBeenCalledTimes(1);
    const notice = document.querySelector("#notice [role=alert]");
    expect(notice?.textContent).toContain(`${words("error.openGit")} Git is turned off`);
    const after = app.get();
    expect({ repo: after.repo, center: after.center, selected: after.selected }).toEqual({
      repo: before.repo,
      center: before.center,
      selected: before.selected,
    });
    expect(document.querySelector("#welcome")?.innerHTML).toBe(welcome);
    notice?.querySelector<HTMLButtonElement>(".desk-error-close")?.click();
    expect(document.querySelector("#notice")?.childElementCount).toBe(0);
    expect(app.get().trouble).toBeNull();
  });
});

describe("the button's words", () => {
  it("follow the desk's language", () => {
    mount(async () => undefined, "ko");
    const ko = words("pair.open", undefined, "ko");
    expect(ko).not.toBe(words("pair.open"));
    headerButton("#toolbar", ko);
    headerButton(".welcome-head", ko);
  });
});
