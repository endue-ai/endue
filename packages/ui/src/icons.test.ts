import { describe, expect, it } from "vitest";
import { hasIcon, ICONS, iconPath } from "./icons";
import { ICONS as exported } from "./index";

describe("the desk's icon set", () => {
  it("holds every icon as path data on the 24 grid, under a name a manifest can write", () => {
    const names = Object.keys(ICONS);
    expect(names.length).toBeGreaterThan(60);
    for (const [name, path] of Object.entries(ICONS)) {
      // The pattern of IconName in specs/app/v0/app.schema.json.
      expect(name, name).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(name.length, name).toBeLessThanOrEqual(32);
      expect(path, name).toMatch(/^M[\dMLHVCSQTAZmlhvcsqtaz .-]+$/);
    }
    expect(exported).toBe(ICONS);
  });

  it("holds the file apps' tools (LK-06)", () => {
    for (const name of [
      "chevron-left",
      "chevron-right",
      "pause",
      "rotate-ccw",
      "rotate-cw",
      "flip",
      "refresh",
      "folder-plus",
      "file-plus",
      "eye-off",
      "music",
    ])
      expect(hasIcon(name), name).toBe(true);
  });

  it("holds the system apps' (LK-09)", () => {
    for (const name of [
      "alert",
      "server",
      "cpu",
      "arrow-up",
      "stop",
      "pencil",
      "trash",
      "paperclip",
      "download",
      "eject",
    ])
      expect(hasIcon(name), name).toBe(true);
  });

  it("holds the developer tools' icons (LK-07)", () => {
    for (const name of [
      "send",
      "upload",
      "arrow-left",
      "lock",
      "unlock",
      "filter",
      "info",
      "wrap",
      "shield",
      "bolt",
      "broom",
      "tag",
      "star",
      "keyboard",
      "memory",
      "commit",
      "merge",
      "cloud",
    ])
      expect(hasIcon(name), name).toBe(true);
  });

  it("holds the communication and schedule apps' (LK-08)", () => {
    for (const name of ["arrow-right", "flag"]) expect(hasIcon(name), name).toBe(true);
  });

  it("holds the apps next to the shell's (LK-05)", () => {
    expect(hasIcon("sun")).toBe(true);
  });

  it("holds the glyphs the shell's own pages draw: the settings window's and the arrangement strip's", () => {
    for (const name of [
      "contrast",
      "phone",
      "hand",
      "accessibility",
      "plug",
      "bag",
      "puzzle",
      "arrange-tile",
      "arrange-cascade",
      "arrange-spread",
      "arrange-restore",
    ])
      expect(hasIcon(name), name).toBe(true);
  });

  it("answers a name's path, and the sparkle's for a name it lacks", () => {
    expect(iconPath("folder")).toBe(ICONS.folder);
    expect(iconPath("no-such-icon")).toBe(ICONS.sparkle);
    expect(hasIcon("folder")).toBe(true);
    expect(hasIcon("no-such-icon")).toBe(false);
    // A name of every object is not an icon.
    expect(hasIcon("toString")).toBe(false);
  });
});
