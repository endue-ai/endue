// @vitest-environment jsdom
// The Apps list's rows (ui/rows.js): a checkbox per app, the list's own row locked on, a failed
// app's reason, and why an app is off for this start only (app.list's heldOff: init.yaml, safe
// mode, a quarantine), with the box still ticked to turn it on. The status line names the desk's own
// key (Mod+Shift+X) that opens Settings › Apps, where apps are managed (ADR 0930).
import { describe, expect, it } from "vitest";
import { HOLDS, row, status, toggleFailure } from "../ui/rows.js";
import { say } from "./say";

type Info = {
  id: string;
  status: "ready" | "failed";
  enabled: boolean;
  builtIn: boolean;
  revision: number;
  manifest?: { name?: string };
  error?: string;
  heldOff?: "init" | "safe-mode" | "quarantine";
};

const app = (id: string, extra: Partial<Info> = {}): Info => ({
  id,
  status: "ready",
  enabled: true,
  builtIn: true,
  revision: 1,
  manifest: { name: id.split(".")[1] },
  ...extra,
});

/** The row's checkbox, in the document (a detached box fires no change). */
const box = (item: HTMLElement) => {
  if (!item.isConnected) document.body.append(item);
  return item.querySelector("input") as HTMLInputElement;
};

describe("a row of the Apps list", () => {
  it("ticks an app that is on and calls back with the new state", () => {
    const toggled: Array<[string, boolean]> = [];
    const item = row(document, app("endue.notes"), {
      self: "endue.sidebar",
      toggle: (id, on) => toggled.push([id, on]),
      t: say,
    });
    expect(item.textContent).toContain("notes");
    expect(box(item).checked).toBe(true);
    box(item).click();
    expect(toggled).toEqual([["endue.notes", false]]);
  });

  it("locks the list's own row on, and a failed app's row with its reason", () => {
    const own = row(document, app("endue.sidebar"), {
      self: "endue.sidebar",
      toggle: () => {},
      t: say,
    });
    expect(box(own).disabled).toBe(true);
    const failed = app("example.broken", {
      status: "failed",
      enabled: false,
      error: "no entry",
    });
    const item = row(document, failed, { self: "endue.sidebar", toggle: () => {}, t: say });
    expect(box(item).disabled).toBe(true);
    const why = item.querySelector(".desk-error-panel") as HTMLElement;
    expect(why.querySelector(".desk-error-title")?.textContent).toBe(
      `${say("load.failed")} ${say("load.cause")} ${say("load.fix")}`,
    );
    expect(why.querySelector("details pre")?.textContent).toBe("no entry");
    // It was so before the list was drawn: a screen reader is not told at once.
    expect(why.hasAttribute("role")).toBe(false);
  });

  it("says why an app is off for this start, and its box still turns it on", () => {
    for (const hold of ["init", "safe-mode", "quarantine"] as const) {
      const toggled: Array<[string, boolean]> = [];
      const held = app("endue.onboarding", { enabled: false, heldOff: hold });
      const item = row(document, held, {
        self: "endue.sidebar",
        toggle: (id, on) => toggled.push([id, on]),
        t: say,
      });
      expect(item.querySelector("small")?.textContent).toBe(say(HOLDS[hold]));
      expect(box(item).disabled).toBe(false);
      box(item).click();
      expect(toggled).toEqual([["endue.onboarding", true]]);
    }
    expect(say(HOLDS.init)).toContain("init.yaml");
  });
});

describe("the status line", () => {
  it("counts the apps and names the key that opens Settings › Apps", () => {
    expect(status(58, "mac", say)).toBe("58 installed · ⇧⌘X opens Settings › Apps");
    expect(status(1, "other", say)).toBe("1 installed · Ctrl+Shift+X opens Settings › Apps");
  });

  it("says why turning an app on or off failed (SH-17)", () => {
    const denied = { code: "permission_denied" };
    expect(toggleFailure("Notes", true, denied, say)).toEqual({
      title: "Could not turn Notes on.",
      error: denied,
    });
    expect(toggleFailure("Notes", false, new Error("The app is busy."), say)).toEqual({
      title: "Could not turn Notes off.",
      cause: "The app is busy.",
    });
  });
});
