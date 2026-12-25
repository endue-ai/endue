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
    expect(map.get("Meta+Shift+D")).toBe("desk.notify.dnd");
    expect(map.get("Meta+]")).toBe("desk.display.focus-next");
    // Desktops are apps/shell/app.json's (⌃1…⌃9 on the Mac): the tabs have ⌘1…⌘9 (ADR 0777).
    expect(map.get("Control+2")).toBeUndefined();
  });

  it("gives a window the keys a Mac app's window has: ⌘N, ⌘T, ⌘W, ⇧⌘W, ⇧⌘] [, ⌘1…⌘9", () => {
    const map = new Map(resolveKeymap(keys, "mac").map((b) => [b.combo, b.command]));
    expect(map.get("Meta+N")).toBe("desk.display.new-surface");
    expect(map.get("Meta+T")).toBe("desk.display.new-tab");
    expect(map.get("Meta+D")).toBeUndefined();
    expect(map.get("Meta+W")).toBe("desk.buffers.close");
    expect(map.get("Meta+Shift+W")).toBe("desk.display.close-window");
    expect(map.get("Meta+Shift+]")).toBe("desk.display.next-tab");
    expect(map.get("Meta+Shift+[")).toBe("desk.display.previous-tab");
    for (let n = 1; n <= 8; n++) expect(map.get(`Meta+${n}`)).toBe(`desk.display.tab-${n}`);
    expect(map.get("Meta+9")).toBe("desk.display.last-tab");
    expect(map.get("Control+Alt+Enter")).toBe("desk.display.maximize");
  });

  it("gives a window a browser's keys elsewhere, its tabs by Alt+1…9 beside Ctrl's desktops", () => {
    const map = new Map(resolveKeymap(keys, "other").map((b) => [b.combo, b.command]));
    expect(map.get("Control+N")).toBe("desk.display.new-surface");
    expect(map.get("Control+T")).toBe("desk.display.new-tab");
    expect(map.get("Control+W")).toBe("desk.buffers.close");
    expect(map.get("Control+Shift+W")).toBe("desk.display.close-window");
    expect(map.get("Control+PageDown")).toBe("desk.display.next-tab");
    expect(map.get("Control+PageUp")).toBe("desk.display.previous-tab");
    for (let n = 1; n <= 8; n++) expect(map.get(`Alt+${n}`)).toBe(`desk.display.tab-${n}`);
    expect(map.get("Alt+9")).toBe("desk.display.last-tab");
    expect(map.get("Control+1")).toBeUndefined();
  });

  it("leaves Mod+T to no built-in app, so New tab is what it runs", () => {
    for (const platform of ["mac", "other"] as const) {
      const taken = appKeys.map((k) =>
        canonical(platform === "mac" && k.mac ? k.mac : k.key, platform),
      );
      for (const combo of resolveKeymap(keys, platform)
        .filter((b) => b.command.startsWith("desk.display."))
        .map((b) => b.combo))
        expect(taken).not.toContain(combo);
    }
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

  it("opens Settings › Apps with Mod+Shift+X, which no app binds, so no app is needed", () => {
    for (const platform of ["mac", "other"] as const) {
      const combo = `${platform === "mac" ? "Meta" : "Control"}+Shift+X`;
      const bound = resolveKeymap(keys, platform).find((b) => b.combo === combo);
      // The one screen that manages apps (ADR 0930), in the runtime: nothing to turn on first. A
      // command of its own, so the keyboard list never names ⇧⌘X beside ⌘, as "Open settings".
      expect(bound?.command).toBe("desk.settings.apps");
      expect(bound?.args).toBeUndefined();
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
