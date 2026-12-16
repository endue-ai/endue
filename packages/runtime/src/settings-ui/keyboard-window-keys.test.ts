// @vitest-environment jsdom
// A window's own keys in Settings › Keyboard (ADR 0777): listed together first, as "Windows and
// tabs", in their own order, and the group a window's menu opens the list at.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommandInfo, Commands } from "../commands";
import { DEFAULT_KEYS } from "../core/keys";
import { WINDOW_KEY_COMMANDS, WINDOW_KEYS_GROUP } from "../core/window-keys";
import type { Keymap } from "../keymap";
import { Settings } from "../settings";
import { keyGroups } from "./key-list";
import { mountKeyboard } from "./keyboard";

const info = (id: string, provider = "desk"): CommandInfo => ({
  id,
  title: id,
  keywords: [],
  provider,
});
const WINDOWS = { id: WINDOW_KEYS_GROUP, name: "Windows and tabs", ids: WINDOW_KEY_COMMANDS };

describe("Settings › Keyboard's Windows and tabs", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it("comes first, in its own order, and takes its commands out of the desk's group", () => {
    const list = [
      info("desk.palette.open"),
      info("desk.display.next-tab"),
      info("endue.notes.new", "endue.notes"),
      info("desk.display.new-tab"),
      info("desk.display.new-surface"),
    ];
    const groups = keyGroups(list, (id) => id, "endue", WINDOWS);
    expect(groups.map((g) => [g.id, g.commands.map((c) => c.id)])).toEqual([
      [
        WINDOW_KEYS_GROUP,
        ["desk.display.new-surface", "desk.display.new-tab", "desk.display.next-tab"],
      ],
      ["desk", ["desk.palette.open"]],
      ["endue.notes", ["endue.notes.new"]],
    ]);
    // A search that finds none of them shows no empty group.
    expect(keyGroups([info("desk.palette.open")], (id) => id, "endue", WINDOWS)[0]?.id).toBe(
      "desk",
    );
  });

  it("holds every window key the desk ships with", () => {
    const window = DEFAULT_KEYS.map((k) => k.command).filter((id) =>
      id.startsWith("desk.display."),
    );
    for (const id of window.filter((id) => !id.startsWith("desk.display.focus-")))
      expect(WINDOW_KEY_COMMANDS).toContain(id);
  });

  it("opens at the group: its heading in sight and focused, a search cleared first", () => {
    vi.stubGlobal("CSS", { escape: (value: string) => value });
    const commands = {
      list: () => [info("desk.palette.open"), info("desk.display.new-tab")],
      onChange: () => () => {},
    } as unknown as Commands;
    const keymap = { onChange: () => () => {} } as unknown as Keymap;
    const keyboard = mountKeyboard({
      settings: new Settings(),
      commands,
      keymap,
      contributed: () => [
        { key: "Mod+T", command: "desk.display.new-tab", owner: "desk" },
        { key: "Mod+K", command: "desk.palette.open", owner: "desk" },
      ],
      platform: "mac",
      language: "en",
    });
    document.body.append(keyboard.el);
    const heading = () =>
      keyboard.el.querySelector<HTMLElement>(`[data-jump="${WINDOW_KEYS_GROUP}"]`);
    expect(heading()?.textContent).toBe("Windows and tabs");
    const search = keyboard.el.querySelector<HTMLInputElement>("input[type='search']");
    if (!search) throw new Error("no search");
    search.value = "palette";
    search.dispatchEvent(new Event("input"));
    expect(heading()).toBeNull();
    Element.prototype.scrollIntoView = vi.fn();
    expect(keyboard.showGroup(WINDOW_KEYS_GROUP)).toBe(true);
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(heading());
    expect(keyboard.showGroup("nowhere")).toBe(false);
    keyboard.dispose();
  });
});
