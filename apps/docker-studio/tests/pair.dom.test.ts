// @vitest-environment jsdom
// Docker Studio and Docker are a pair on one engine (ADR 0263): the studio's header opens Docker in
// one press, with the desk's own command, and a failure to open is said in the studio's words while
// the window stays as it was.
import { afterEach, describe, expect, it } from "vitest";
import { PAGES } from "../ui/pages.js";
import { createStudio } from "../ui/studio.js";
import { say, words } from "./words";

const english = await words();

/** The studio's window on a bridge with no engine, its desk commands answered by `run`. */
function studio(run: (id: string, args: unknown) => unknown) {
  const ran: Array<[string, unknown]> = [];
  const ctx = {
    bridge: {
      onEvent: () => () => {},
      call: async (method: string) => {
        throw Object.assign(new Error(`${method} is not here`), { code: "unsupported" });
      },
    },
    messages: english,
    commands: {
      on: () => {},
      run: async (id: string, args: unknown) => {
        ran.push([id, args]);
        return run(id, args);
      },
    },
    state: { get: () => undefined, set: () => {} },
    settings: { get: async () => undefined, set: async () => {}, onChange: () => () => {} },
  };
  const app = createStudio(ctx, document, PAGES);
  app.go("containers");
  const header = () => document.querySelector("header") as HTMLElement;
  const named = (name: string) =>
    [...header().querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent?.trim() === name,
    );
  return { app, ran, header, named };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => document.body.replaceChildren());

describe("Docker, from Docker Studio's header", () => {
  it("opens Docker from the header", async () => {
    const { ran, named } = studio(() => ({ opened: true }));
    const button = named("Open Docker");
    expect(button, "a header button named Open Docker").toBeDefined();
    expect(button?.textContent?.trim()).toBe(say("shell.openDocker"));
    // A kit control in the header's actions, quiet beside the page's own buttons.
    expect(button?.closest(".desk-header-actions")).not.toBeNull();
    expect(button?.classList.contains("desk-btn")).toBe(true);
    expect(button?.classList.contains("desk-btn-quiet")).toBe(true);
    button?.click();
    await settle();
    expect(ran).toEqual([["desk.apps.open", { app: "endue.docker" }]]);
    expect(document.querySelector("desk-toast")).toBeNull();
  });

  it("keeps the button when another page's buttons show", () => {
    const { app, named } = studio(() => ({ opened: true }));
    app.go("images");
    app.retool();
    expect(named("Open Docker")).toBeDefined();
  });

  it("says why Docker did not open", async () => {
    const reason = "The app endue.docker is not installed.";
    const { ran, named, app } = studio(() => {
      throw new Error(reason);
    });
    const page = app.store.state.page;
    const content = document.querySelector("main.content")?.innerHTML;
    named("Open Docker")?.click();
    await settle();
    expect(ran).toEqual([["desk.apps.open", { app: "endue.docker" }]]);
    const toast = document.querySelector("desk-toast");
    expect(toast?.getAttribute("tone")).toBe("error");
    expect(toast?.textContent).toBe(`${say("shell.dockerDidNotOpen")} ${reason}`);
    // The window stays as it was.
    expect(app.store.state.page).toBe(page);
    expect(document.querySelector("main.content")?.innerHTML).toBe(content);
  });
});
