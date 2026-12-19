// @vitest-environment jsdom
// The settings window's icons are the desk's set (LK-11): its sections, the search, the close and
// the row's chevron, drawn on the 24 grid with the set's 2 stroke.
import { hasIcon, ICONS } from "@endue-ai/ui";
import { describe, expect, it } from "vitest";
import { SETTINGS_ICONS, settingsIcon } from "./icons";

const SECTIONS = [
  "account",
  "general",
  "appearance",
  "brain",
  "keyboard",
  "voice",
  "phone",
  "hands",
  "notifications",
  "accessibility",
  "connections",
  "market",
  "apps",
];

describe("the settings window's icons", () => {
  it("are icons of the desk's set, one for every section and control", () => {
    for (const name of [...SECTIONS, "search", "close", "chevron"]) {
      const set = SETTINGS_ICONS[name];
      expect(set && hasIcon(set), name).toBe(true);
    }
  });

  it("draw the set's path at its stroke, in the text's colour", () => {
    const svg = settingsIcon("market", 16);
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("stroke-width")).toBe("2");
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("width")).toBe("16");
    expect(svg.dataset.icon).toBe("bag");
    expect(svg.querySelector("path")?.getAttribute("d")).toBe(ICONS.bag);
  });

  it("draws the settings icon for a section it does not know", () => {
    expect(settingsIcon("no-such-section").dataset.icon).toBe("settings");
  });
});
