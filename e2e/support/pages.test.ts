import { describe, expect, it, vi } from "vitest";

// The helpers drive a session of WebdriverIO's: these pages stand for its, the desk's first.
const pages: Record<string, string | null> = {
  desk: "desk-app://app/index.html",
  starting: null,
  notes: "desk-app-surface://main.endue-notes/endue.notes/ui/index.html?v=3",
  island: "desk-app-surface://localhost/endue.eris/ui/hud.html?lang=en",
};
let at = "desk";
const browser = {
  getWindowHandle: async () => at,
  getWindowHandles: async () => Object.keys(pages),
  switchToWindow: async (handle: string) => {
    at = handle;
  },
  getUrl: async () => pages[at],
  waitUntil: async (is: () => Promise<boolean>) => is(),
};
vi.mock("@wdio/globals", () => ({ browser }));

const { appPage, inAppPage, inIsland, isIsland } = await import("./pages");

describe("inAppPage", () => {
  it("passes over a page that has no address yet, and comes back to the desk's", async () => {
    expect(await inAppPage("endue.notes", async () => at)).toBe("notes");
    expect(at).toBe("desk");
  });
});

describe("inIsland", () => {
  it("runs in the page of Eris's island, whatever its language, and in no window of her app", async () => {
    expect(await inIsland(async () => at)).toBe("island");
    expect(at).toBe("desk");
    expect(isIsland("desk-app-surface://localhost/endue.eris/ui/hud.html")).toBe(true);
    for (const url of ["", "about:blank", "desk-app-surface://localhost/endue.eris/ui/hud.html.js"])
      expect(isIsland(url)).toBe(false);
    expect(isIsland("desk-app-surface://main.endue-eris/endue.eris/ui/hud.html")).toBe(false);
  });
});

describe("appPage", () => {
  it("is the page of the app's first window, on the window's own host", () => {
    const notes = "desk-app-surface://main.endue-notes/endue.notes/ui/index.html?v=3";
    expect(appPage(notes, "endue.notes")).toBe(true);
    expect(appPage(notes, "endue.eris")).toBe(false);
    // An app whose id starts as another's does.
    expect(appPage(notes, "endue.note")).toBe(false);
  });

  it("tells an app's windows apart by the number in the host", () => {
    const second = "desk-app-surface://main--2.endue-notes/endue.notes/ui/index.html?v=3";
    expect(appPage(second, "endue.notes@2")).toBe(true);
    expect(appPage(second, "endue.notes")).toBe(false);
    expect(appPage(second, "endue.notes@3")).toBe(false);
  });

  it("is never what the desk opens of the app's files on the host its own pages share", () => {
    // Eris's island is open from the start; taken for her window, a test looks for its tabs there.
    const island = "desk-app-surface://localhost/endue.eris/ui/hud.html?lang=en";
    expect(appPage(island, "endue.eris")).toBe(false);
    const window = "desk-app-surface://main.endue-eris/endue.eris/ui/index.html?v=1";
    expect(appPage(window, "endue.eris")).toBe(true);
  });

  it("is no page of the desk's own or of the web", () => {
    for (const url of ["", "about:blank", "desk-app://app/index.html", "https://endue.notes/ui/"])
      expect(appPage(url, "endue.notes")).toBe(false);
  });
});
