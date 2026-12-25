// @vitest-environment jsdom
// desk.settings.find: the palette's Settings group (#304). The sections and the rows apps
// declare, found by their words, each opening Settings at that section and row.
import { afterEach, describe, expect, it, vi } from "vitest";
import { Settings } from "../settings";
import { appSettings } from "./declared";
import { revealRow, settingsResults } from "./find";

const hub = {
  policy: {
    settings: {
      "endue.calendar.week-start": {
        owner: "endue.calendar",
        kind: "string",
        default: "monday",
        description: "The first day of the week",
      },
      "endue.notes.wrap": { owner: "endue.notes", kind: "boolean", default: true },
    },
  },
  apps: [
    { id: "endue.calendar", manifest: { name: "Calendar" } },
    { id: "endue.notes", manifest: { name: "Notes" } },
  ],
  settings: new Settings(),
} as never;

afterEach(() => {
  document.body.replaceChildren();
});

describe("desk.settings.find", () => {
  it("lists the sections and the rows apps declare", () => {
    // Appearance's own words hold a week too: its button names show for a new desk's first one.
    expect(settingsResults("week", { hub, language: "en" })).toEqual([
      {
        id: "settings:appearance",
        title: "Appearance",
        detail: "Settings",
        kind: "setting",
        actions: [
          {
            command: "desk.settings.open",
            title: "Open in Settings",
            args: { section: "appearance" },
          },
        ],
      },
      {
        id: "setting:endue.calendar.week-start",
        title: "Week start",
        detail: "Settings › Apps · Calendar",
        kind: "setting",
        actions: [
          {
            command: "desk.settings.open",
            title: "Open in Settings",
            args: { section: "apps", row: "endue.calendar.week-start" },
          },
        ],
      },
    ]);
    // Keyboard is a tab of Input now (ADR 0945): the result opens Input at it.
    const keyboard = settingsResults("keyboard", { hub, language: "en" });
    expect(keyboard[0]).toMatchObject({
      id: "settings:keyboard:keys",
      title: "Input › Keyboard",
      actions: [{ command: "desk.settings.open", args: { section: "keyboard", tab: "keys" } }],
    });
    expect(settingsResults("market", { hub, language: "en" })[0]).toMatchObject({
      title: "Apps › Market",
      actions: [{ args: { section: "apps", tab: "market" } }],
    });
    // The palette's own key is a row of Settings › Input.
    expect(settingsResults("search desk", { hub, language: "en" }).map((r) => r.id)).toContain(
      "setting:desk.palette.shortcut",
    );
    expect(settingsResults("", { hub, language: "en" })).toEqual([]);
    expect(settingsResults("zzzz", { hub, language: "en" })).toEqual([]);
    expect(settingsResults("e", { hub, language: "en" }, 2)).toHaveLength(2);
  });

  it("desk.settings.open with a row opens Settings at that row", () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const panel = appSettings({ hub, preferences: { set() {} }, language: "en" });
    document.body.append(panel);
    expect(revealRow(panel, "endue.calendar.week-start")).toBe(true);
    const control = panel.querySelector('[data-key="setting-endue.calendar.week-start"]');
    expect(document.activeElement).toBe(control);
    expect(scrolled).toHaveBeenCalled();
    expect(control?.closest(".settings-row")?.classList.contains("found")).toBe(true);
    expect(revealRow(panel, "endue.nothing")).toBe(false);
  });
});
