import { describe, expect, it, vi } from "vitest";
import { DEFAULT_KEYS } from "../../../packages/runtime/src/core/keys";
import { canonical, comboOf, DESK_KEYS, decide, type KeyPress, keyHandler } from "../ui/keys.js";
import type { Platform } from "../ui/shell.js";

const press = (
  key: string,
  mods: Partial<Pick<KeyPress, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">> = {},
): KeyPress => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

const on = (
  platform: Platform,
  key: KeyPress,
  extra: { deskKeys?: string[]; hasSelection?: boolean } = {},
) => decide(key, { platform, ...extra });

describe("combos", () => {
  it("name a press as the runtime's keymap does", () => {
    expect(comboOf(press("k", { metaKey: true }))).toBe("Meta+K");
    expect(comboOf(press("Tab", { ctrlKey: true, shiftKey: true }))).toBe("Control+Shift+Tab");
    expect(comboOf(press("`", { ctrlKey: true }))).toBe("Control+`");
    expect(comboOf(press("Escape"))).toBe("Escape");
  });

  it("read Mod, Ctrl, Cmd and Option the way people write them", () => {
    expect(canonical("Mod+K", "mac")).toBe("Meta+K");
    expect(canonical("Mod+K", "linux")).toBe("Control+K");
    expect(canonical("Ctrl+Shift+Tab", "mac")).toBe("Control+Shift+Tab");
    expect(canonical("Cmd+Option+D", "mac")).toBe("Meta+Alt+D");
    expect(canonical("Control+`", "windows")).toBe("Control+`");
    expect(canonical("Shift+Mod++", "linux")).toBe("Control+Shift++");
  });
});

describe("who gets a key pressed in a terminal", () => {
  it("the shell gets Escape, letters and Control chords, on every platform", () => {
    for (const platform of ["mac", "linux", "windows"] as const) {
      expect(on(platform, press("Escape"))).toBe("terminal");
      expect(on(platform, press("a"))).toBe("terminal");
      expect(on(platform, press("c", { ctrlKey: true }))).toBe("terminal");
      expect(on(platform, press("r", { ctrlKey: true }))).toBe("terminal");
      expect(on(platform, press("ArrowUp"))).toBe("terminal");
      expect(on(platform, press("d", { altKey: true }))).toBe("terminal");
    }
  });

  it("on macOS ⌥← and ⌥→ type ESC b and ESC f, a word back and forward, as Terminal.app does (#160)", () => {
    expect(on("mac", press("ArrowLeft", { altKey: true }))).toEqual({ type: "\x1bb" });
    expect(on("mac", press("ArrowRight", { altKey: true }))).toEqual({ type: "\x1bf" });
    // With another modifier, and on the other platforms, xterm's own sequence goes.
    expect(on("mac", press("ArrowLeft", { altKey: true, shiftKey: true }))).toBe("terminal");
    expect(on("mac", press("ArrowLeft"))).toBe("terminal");
    expect(on("linux", press("ArrowLeft", { altKey: true }))).toBe("terminal");
    expect(on("windows", press("ArrowRight", { altKey: true }))).toBe("terminal");
  });

  it("the desk gets its own chords: the palette, buffers, windows and desktops", () => {
    expect(on("mac", press("k", { metaKey: true }))).toBe("desk");
    expect(on("linux", press("k", { ctrlKey: true }))).toBe("desk");
    expect(on("mac", press("k", { ctrlKey: true }))).toBe("terminal");
    expect(on("mac", press("`", { ctrlKey: true }))).toBe("desk");
    expect(on("windows", press("`", { ctrlKey: true }))).toBe("desk");
    expect(on("linux", press("Tab", { ctrlKey: true }))).toBe("desk");
    expect(on("linux", press("1", { ctrlKey: true }))).toBe("desk");
    expect(on("linux", press("T", { ctrlKey: true, shiftKey: true }))).toBe("desk");
    expect(on("linux", press("d", { ctrlKey: true, altKey: true }))).toBe("desk");
    expect(on("mac", press("w", { metaKey: true }))).toBe("desk");
  });

  it("on macOS every other Command chord goes to the desk too", () => {
    expect(on("mac", press("q", { metaKey: true }))).toBe("desk");
    expect(on("mac", press("c", { metaKey: true, shiftKey: true }))).toBe("desk");
  });

  it("the clipboard gets copy over a selection and paste, as each platform spells them", () => {
    expect(on("mac", press("c", { metaKey: true }), { hasSelection: true })).toBe("copy");
    expect(on("mac", press("c", { metaKey: true }))).toBe("desk");
    expect(on("mac", press("v", { metaKey: true }))).toBe("paste");
    expect(on("linux", press("C", { ctrlKey: true, shiftKey: true }))).toBe("copy");
    expect(on("linux", press("V", { ctrlKey: true, shiftKey: true }))).toBe("paste");
    expect(on("windows", press("c", { ctrlKey: true }), { hasSelection: true })).toBe("copy");
    expect(on("windows", press("c", { ctrlKey: true }))).toBe("terminal");
    expect(on("windows", press("v", { ctrlKey: true }))).toBe("paste");
    // A Control+Alt chord no default binds is the shell's, a selection or not: it is not copy.
    expect(on("linux", press("x", { ctrlKey: true, altKey: true }), { hasSelection: true })).toBe(
      "terminal",
    );
  });

  it("the window arrangement chords reach the desk on Linux and Windows", () => {
    for (const platform of ["linux", "windows"] as const) {
      for (const key of ["g", "c", "s", "z"]) {
        const chord = press(key, { ctrlKey: true, altKey: true });
        expect(on(platform, chord), `${platform}: Control+Alt+${key}`).toBe("desk");
        expect(on(platform, chord, { hasSelection: true })).toBe("desk");
      }
    }
  });

  it("the settings add chords for the desk", () => {
    expect(on("linux", press("q", { ctrlKey: true }))).toBe("terminal");
    expect(on("linux", press("q", { ctrlKey: true }), { deskKeys: ["Ctrl+Q"] })).toBe("desk");
    expect(on("mac", press("q", { ctrlKey: true }), { deskKeys: ["Mod+Q"] })).toBe("terminal");
    expect(on("mac", press("q", { metaKey: true }), { deskKeys: ["Mod+Q"] })).toBe("desk");
  });

  it("keeps Option and a digit for the shell on macOS, where a window's tabs are ⌘1…⌘9 (ADR 0777)", () => {
    expect(on("mac", press("1", { altKey: true }))).toBe("terminal");
    expect(on("mac", press("1", { metaKey: true }))).toBe("desk");
    expect(on("linux", press("1", { altKey: true }))).toBe("desk");
    expect(on("linux", press("d", { ctrlKey: true }))).toBe("terminal");
  });

  it("moves the focus to the pane beside with Mod, Shift and an arrow, its own keys and not the desk's", () => {
    for (const platform of ["mac", "linux", "windows"] as const) {
      const mod = platform === "mac" ? "metaKey" : "ctrlKey";
      for (const [arrow, pane] of [
        ["ArrowLeft", "left"],
        ["ArrowRight", "right"],
        ["ArrowUp", "up"],
        ["ArrowDown", "down"],
      ] as const) {
        const chord = press(arrow, { [mod]: true, shiftKey: true });
        expect(on(platform, chord), `${platform}: ${arrow}`).toEqual({ pane });
      }
    }
    // A person who hands them to the desk has them there.
    const left = press("ArrowLeft", { metaKey: true, shiftKey: true });
    expect(on("mac", left, { deskKeys: ["Mod+Shift+ArrowLeft"] })).toBe("desk");
  });

  it("moves the focus itself on such a key, which neither the shell nor the page gets", () => {
    const pane = vi.fn();
    const handle = keyHandler({
      actions: { key: (p) => decide(p, { platform: "mac" }), input: vi.fn(), pane },
      copy: vi.fn(),
      find: vi.fn(),
    });
    const event = {
      ...press("ArrowUp", { metaKey: true, shiftKey: true }),
      type: "keydown",
      preventDefault: vi.fn(),
    } as unknown as KeyboardEvent;
    const term = { hasSelection: () => false } as unknown as Parameters<typeof handle>[1];
    expect(handle("t-1", term, event)).toBe(false);
    expect(pane).toHaveBeenCalledWith("up");
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("lists the desk's keys as the core binds them", () => {
    for (const chord of ["Mod+K", "Mod+B", "Mod+W", "Control+Tab", "Control+1", "Mod+Shift+T"]) {
      expect(DESK_KEYS).toContain(chord);
    }
  });
});

describe("Desk navigation inside the terminal", () => {
  it("keeps Option-Space and Enter for the shell: the desk opens its talk line with Enter on the desk itself", () => {
    for (const platform of ["mac", "linux", "windows"] as const) {
      expect(on(platform, press(" ", { altKey: true }))).toBe("terminal");
      expect(on(platform, press("Enter"))).toBe("terminal");
    }
  });
  it("buffer navigation reaches the desk on every platform", () => {
    for (const platform of ["mac", "linux", "windows"] as const) {
      for (const key of ["ArrowLeft", "ArrowRight"]) {
        const modifiers = { altKey: true, [platform === "mac" ? "metaKey" : "ctrlKey"]: true };
        expect(on(platform, press(key, modifiers)), `${platform}: ${key}`).toBe("desk");
      }
    }
  });

  it("every shipped desk chord except Escape and Enter reaches the desk", () => {
    for (const { key, mac, command } of DEFAULT_KEYS) {
      // Escape cancels shell input and Enter runs it: both are the terminal's (Enter opens the
      // talk line on the desk itself only, ADR 0771).
      if (key === "Escape" || key === "Enter") continue;
      for (const platform of ["mac", "linux", "windows"] as const) {
        const chord = (platform === "mac" && mac) || key;
        const parts = canonical(chord, platform).split("+");
        const pressed = parts.pop() ?? "";
        const event = press(pressed, {
          metaKey: parts.includes("Meta"),
          ctrlKey: parts.includes("Control"),
          altKey: parts.includes("Alt"),
          shiftKey: parts.includes("Shift"),
        });
        expect(on(platform, event), `${platform}: ${chord} (${command})`).toBe("desk");
      }
    }
  });
});
