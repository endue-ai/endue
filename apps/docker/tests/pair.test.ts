// @vitest-environment jsdom
// Docker and Docker Studio are a pair on one engine (ADR 0263): Docker's header opens Docker Studio
// in one press, with the desk's own command, and a failure to open is said in the app's words while
// the window stays as it was.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createView } from "../ui/view.js";
import { useMessages } from "../ui/words.js";
import { mount } from "./harness";
import { app, en, say } from "./words";

const html = readFileSync(join(app, "ui/index.html"), "utf8");

/** The real page, its buttons handed to the mounted app's keys, as main.js wires them. */
function page(keys: Record<string, (...args: unknown[]) => unknown>) {
  document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, "");
  useMessages(en);
  createView(document, (action, ...args) => keys[action]?.(...args));
  const named = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("header button")].find(
      (button) => button.textContent?.trim() === name,
    );
  return { named };
}

afterEach(() => {
  document.documentElement.innerHTML = "";
});

describe("Docker Studio, from Docker's header", () => {
  it("opens Docker Studio from the header", async () => {
    const m = await mount({ commands: { "desk.apps.open": () => ({ opened: true }) } });
    const { named } = page(m.keys);
    const button = named("Open Docker Studio");
    expect(button, "a header button named Open Docker Studio").toBeDefined();
    expect(button?.textContent?.trim()).toBe(say("head.openStudio"));
    expect(button?.className).toBe("desk-btn desk-btn-quiet");
    button?.click();
    await m.settle();
    expect(m.ran("desk.apps.open")).toEqual([{ app: "endue.docker-studio" }]);
    expect(m.view.said).toEqual([]);
  });

  it("says why Docker Studio did not open", async () => {
    const reason = "The app endue.docker-studio is not installed.";
    const m = await mount({
      commands: {
        "desk.apps.open": () => {
          throw new Error(reason);
        },
      },
    });
    await m.keys.containers?.();
    await m.settle();
    const shown = [...m.view.shown];
    const lists = m.view.lists.length;
    const panes = m.view.panes.length;
    page(m.keys).named("Open Docker Studio")?.click();
    await m.settle();
    expect(m.ran("desk.apps.open")).toEqual([{ app: "endue.docker-studio" }]);
    expect(m.view.said.at(-1)).toBe(say("error.studioDidNotOpen", { reason }));
    expect(m.view.said.at(-1)).toContain(reason);
    // The list stays: nothing else was shown, read or opened.
    expect(m.view.shown).toEqual(shown);
    expect(m.view.shown.at(-1)).toBe("containers");
    expect(m.view.lists).toHaveLength(lists);
    expect(m.view.panes).toHaveLength(panes);
  });
});
