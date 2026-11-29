import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonical } from "../input";
import { resolveKeymap } from "../keymap";
import { DEFAULT_KEYS as keys } from "./keys";

const APPS = new URL("../../../../apps/", import.meta.url);
/** Every key the built-in apps contribute, as their app.json writes it. */
const appKeys = readdirSync(APPS).flatMap((name) => {
  try {
    const manifest = JSON.parse(readFileSync(new URL(`${name}/app.json`, APPS), "utf8"));
    return (manifest.contributes?.keys ?? []) as Array<{ key: string; mac?: string }>;
  } catch {
    return [];
  }
});

describe("the default keymap", () => {
  it("binds each key once, to a desk.* command", () => {
    const combos = keys.map((key) => key.key);
    expect(new Set(combos).size).toBe(combos.length);
    for (const key of keys) expect(key.command).toMatch(/^desk\.[a-z]+\.[a-z0-9-]+$/);
  });

  it("gives the shell's tabs and desktops keys that clash with no policy's", () => {
    const map = new Map(resolveKeymap(keys, "mac").map((b) => [b.combo, b.command]));
    expect(map.get("Meta+D")).toBe("desk.display.new-tab");
    expect(map.get("Control+PageDown")).toBe("desk.display.next-tab");
    expect(map.get("Control+PageUp")).toBe("desk.display.previous-tab");
    expect(map.get("Meta+Shift+D")).toBe("desk.notify.dnd");
    expect(map.get("Meta+W")).toBe("desk.buffers.close");
    expect(map.get("Meta+]")).toBe("desk.display.focus-next");
    expect(map.get("Control+2")).toBe("desk.shell.desktop-2");
  });

  it("binds Mod+Shift+/ to desk.describe.open", () => {
    for (const [platform, combo] of [
      ["mac", "Meta+Shift+/"],
      ["other", "Control+Shift+/"],
    ] as const) {
      const map = new Map(resolveKeymap(keys, platform).map((b) => [b.combo, b.command]));
      expect(map.get(combo)).toBe("desk.describe.open");
    }
  });

  it("opens the palette with Mod+K and quits with Escape, on every platform", () => {
    for (const [platform, combo] of [
      ["mac", "Meta+K"],
      ["other", "Control+K"],
    ] as const) {
      const map = new Map(resolveKeymap(keys, platform).map((b) => [b.combo, b.command]));
      expect(map.get(combo)).toBe("desk.palette.open");
      expect(map.get("Escape")).toBe("desk.keys.quit");
    }
  });

  it("opens the Apps list with Mod+Shift+X, which no app binds, so no app is needed", () => {
    for (const platform of ["mac", "other"] as const) {
      const combo = `${platform === "mac" ? "Meta" : "Control"}+Shift+X`;
      const bound = resolveKeymap(keys, platform).find((b) => b.combo === combo);
      expect(bound?.command).toBe("desk.apps.open");
      expect(bound?.args).toEqual({ app: "endue.sidebar" });
      const taken = appKeys.map((k) =>
        canonical(platform === "mac" && k.mac ? k.mac : k.key, platform),
      );
      expect(taken).not.toContain(combo);
    }
  });

  it("arranges windows with Mod+Alt+G, C, S and Z, which no other default or app binds", () => {
    const arrange = {
      G: "desk.windows.tile",
      C: "desk.windows.cascade",
      S: "desk.windows.spread",
      Z: "desk.windows.restore-arrangement",
    };
    expect(appKeys.length).toBeGreaterThan(0);
    for (const platform of ["mac", "other"] as const) {
      const mod = platform === "mac" ? "Meta" : "Control";
      const map = new Map(resolveKeymap(keys, platform).map((b) => [b.combo, b.command]));
      const taken = appKeys.map((k) =>
        canonical(platform === "mac" && k.mac ? k.mac : k.key, platform),
      );
      for (const [letter, command] of Object.entries(arrange)) {
        const combo = `${mod}+Alt+${letter}`;
        expect(map.get(combo)).toBe(command);
        expect(keys.filter((k) => canonical(k.key, platform) === combo)).toHaveLength(1);
        expect(taken).not.toContain(combo);
      }
    }
  });
});
