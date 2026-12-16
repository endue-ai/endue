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

  it("answers a name's path, and the sparkle's for a name it lacks", () => {
    expect(iconPath("folder")).toBe(ICONS.folder);
    expect(iconPath("no-such-icon")).toBe(ICONS.sparkle);
    expect(hasIcon("folder")).toBe(true);
    expect(hasIcon("no-such-icon")).toBe(false);
    // A name of every object is not an icon.
    expect(hasIcon("toString")).toBe(false);
  });
});
