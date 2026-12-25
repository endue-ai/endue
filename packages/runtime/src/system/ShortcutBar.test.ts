// @vitest-environment jsdom
// The shortcut bar (ADR 0274): Search on a fresh desk, a "+" that puts apps and commands on it
// and takes them off, a menu that moves and removes one, and the commands that do the same.
import type { AppInfo } from "@endue-ai/bridge";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CommandInfo, CommandSpec } from "../commands";
import { CORE_SETTINGS } from "../core/defaults";
import { Settings } from "../settings";
import { appIconsFrom } from "../shell/app-icons";
import type { ShellCtx } from "../shell/context";
import { Store, sampleState } from "../shell/state";
import korean from "./messages/ko.json";
import { mountShortcutBar } from "./ShortcutBar";
import { SHORTCUTS, type Shortcut } from "./shortcuts";

const app = (id: string, name: string, over: Partial<AppInfo> = {}): AppInfo =>
  ({
    id,
    status: "ready",
    enabled: true,
    builtIn: true,
    revision: 1,
    manifest: { id, name, version: "0.1.0", kind: "ui", surfaces: [] },
    ...over,
  }) as AppInfo;

const REGISTRY: CommandInfo[] = [
  { id: "desk.palette.open", title: "Search endue and this computer", keywords: [], provider: "x" },
  { id: "endue.launcher.open", title: "Launcher: Show all apps", keywords: [], provider: "x" },
  { id: "desk.windows.tile", title: "Tile windows", keywords: ["arrange"], provider: "desk" },
];

function setup(apps: AppInfo[] = [app("endue.notes", "Notes"), app("endue.terminal", "Terminal")]) {
  const settings = new Settings();
  settings.setDefaults(CORE_SETTINGS);
  const defined = new Map<string, CommandSpec>();
  const ran: Array<[string, unknown]> = [];
  const store = new Store(sampleState("en", 0));
  const ctx = {
    store,
    runtime: {
      settings,
      notify: vi.fn(),
      apps: { listed: () => apps, onListed: () => () => {} },
      commands: {
        define: (id: string, spec: CommandSpec) => {
          defined.set(id, spec);
          return () => defined.delete(id);
        },
        run: async (id: string, args?: unknown) => {
          ran.push([id, args]);
          return defined.get(id)?.run(args, {});
        },
        list: () => REGISTRY,
        onChange: () => () => {},
      },
    },
  } as unknown as ShellCtx;
  const root = document.createElement("div");
  document.body.append(root);
  const unmount = mountShortcutBar(root, ctx);
  const keys = () =>
    [...root.querySelectorAll<HTMLElement>(".shortcuts button")].map((b) => b.dataset.key);
  const button = (key: string) =>
    root.querySelector<HTMLElement>(`.shortcuts [data-key="${key}"]`) as HTMLElement;
  const choice = (key: string) =>
    root.querySelector<HTMLElement>(`.shortcuts-popover [data-choice="${key}"]`);
  const kept = () => settings.get<Shortcut[]>(SHORTCUTS);
  return { settings, defined, ran, store, root, unmount, keys, button, choice, kept };
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }),
  );
const focused = () => (document.activeElement as HTMLElement | null)?.dataset.key;
const rightClick = (el: HTMLElement) =>
  el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));

afterEach(() => {
  document.body.replaceChildren();
  appIconsFrom(() => []);
});

describe("the shortcut bar (ADR 0274)", () => {
  it("holds Search and a +, All apps too with each thing in one place, and tells its layer how many buttons it has", async () => {
    const { root, keys, button, unmount, settings, ran } = setup();
    expect(root.querySelector(".shortcuts")?.getAttribute("aria-label")).toBe("Shortcuts");
    // Five places, the default (ADR 0841): the launcher keeps its own button at the bottom left.
    expect(keys()).toEqual(["shortcut-command:desk.palette.open", "shortcuts-add"]);
    expect(root.style.getPropertyValue("--shortcuts-count")).toBe("2");
    // Opening an app is the bar's, with each thing in one place on the edges (ADR 0816).
    settings.set("desk.shell.edges", "one");
    expect(keys()).toEqual([
      "shortcut-command:desk.palette.open",
      "shortcuts-apps",
      "shortcuts-add",
    ]);
    const search = button("shortcut-command:desk.palette.open");
    expect(search.getAttribute("aria-label")).toBe("Search");
    expect(search.querySelector("svg")?.dataset.icon).toBe("search");
    expect(button("shortcuts-apps").getAttribute("aria-label")).toBe("All apps");
    expect(button("shortcuts-add").getAttribute("aria-expanded")).toBe("false");
    expect(root.style.getPropertyValue("--shortcuts-count")).toBe("3");
    button("shortcuts-apps").click();
    await Promise.resolve();
    expect(ran.at(-1)?.[0]).toBe("endue.launcher.open");
    // Every way there: the launcher keeps its own button at the bottom left.
    settings.set("desk.shell.edges", "all");
    expect(keys()).toEqual(["shortcut-command:desk.palette.open", "shortcuts-add"]);
    expect(root.style.getPropertyValue("--shortcuts-count")).toBe("2");
    // A launcher shortcut of the person's own is the one way there.
    settings.set("desk.shell.edges", "one");
    settings.set(SHORTCUTS, [{ command: "endue.launcher.open" }]);
    expect(keys()).toEqual(["shortcut-command:endue.launcher.open", "shortcuts-add"]);
    unmount();
    expect(root.style.getPropertyValue("--shortcuts-count")).toBe("");
    expect(root.querySelector(".shortcuts")).toBeNull();
  });

  it("names each button with a word under it, for a new desk's first week (ADR 0817)", () => {
    const { root, settings } = setup();
    // With each thing in one place the bar holds All apps too (ADR 0816).
    settings.set("desk.shell.edges", "one");
    // Each word follows its button; names.css shows them only while the shell says so.
    const words = [...root.querySelectorAll<HTMLElement>(".shortcuts > .bar-name")].map((w) => [
      (w.previousElementSibling as HTMLElement).dataset.key,
      w.textContent,
    ]);
    expect(words).toEqual([
      ["shortcut-command:desk.palette.open", "Search"],
      ["shortcuts-apps", "Apps"],
      ["shortcuts-add", "Add"],
    ]);
  });

  it("a press runs its command, or opens its app, and closes what was open", async () => {
    const { settings, store, ran, button } = setup();
    // The apps as the desk lists them: Notes names its icon in its manifest.
    const named = { id: "endue.notes", manifest: { id: "endue.notes", icon: "note" } } as AppInfo;
    appIconsFrom(() => [named]);
    settings.set(SHORTCUTS, [{ command: "desk.palette.open" }, { app: "endue.notes" }]);
    const notes = button("shortcut-app:endue.notes");
    expect(notes.getAttribute("aria-label")).toBe("Notes");
    // An app shows the mark its windows show, with the icon it names (ADR 0273, ADR 0944).
    expect(notes.querySelector<SVGElement>(".desk-app-mark svg")?.dataset.icon).toBe("note");
    store.set({ popover: "account" });
    notes.click();
    expect(store.get().popover).toBeNull();
    button("shortcut-command:desk.palette.open").click();
    await vi.waitFor(() =>
      expect(ran).toEqual([
        ["desk.apps.open", { app: "endue.notes" }],
        ["desk.palette.open", undefined],
      ]),
    );
  });

  it("the + lists the desk's actions and the apps; a press puts one on or takes it off", () => {
    const { store, root, button, choice, kept, keys } = setup();
    button("shortcuts-add").click();
    expect(store.get().popover).toBe("shortcuts");
    const popover = root.querySelector<HTMLElement>(".shortcuts-popover");
    expect(popover?.getAttribute("role")).toBe("dialog");
    expect(focused()).toBe("shortcuts-filter");
    expect(button("shortcuts-add").getAttribute("aria-expanded")).toBe("true");
    const titles = [...(popover?.querySelectorAll(".pop-title") ?? [])].map((t) => t.textContent);
    expect(titles).toEqual(["endue", "Apps"]);
    expect(korean["system.shortcuts.desk"]).toBe("endue");
    expect(choice("command:desk.palette.open")?.getAttribute("aria-pressed")).toBe("true");

    choice("app:endue.notes")?.click();
    expect(kept()).toEqual([{ command: "desk.palette.open" }, { app: "endue.notes" }]);
    expect(keys()).toContain("shortcut-app:endue.notes");
    expect(choice("app:endue.notes")?.getAttribute("aria-pressed")).toBe("true");
    // The list stays open for the next one; the same press takes it off again.
    expect(store.get().popover).toBe("shortcuts");
    choice("app:endue.notes")?.click();
    expect(kept()).toEqual([{ command: "desk.palette.open" }]);
    choice("command:desk.palette.open")?.click();
    expect(kept()).toEqual([]);
    expect(keys()).toEqual(["shortcuts-add"]);
  });

  it("typing finds commands too, Enter takes the first, Escape gives the + the focus", () => {
    const { store, root, button, kept } = setup();
    button("shortcuts-add").click();
    const field = root.querySelector<HTMLInputElement>(".shortcuts-filter") as HTMLInputElement;
    field.value = "tile";
    field.dispatchEvent(new Event("input"));
    const rows = () =>
      [...root.querySelectorAll<HTMLElement>(".shortcuts-choice")].map((r) => r.dataset.choice);
    expect(rows()).toEqual(["command:desk.windows.tile"]);
    // The field is the same element: typing never draws it anew.
    expect(root.querySelector(".shortcuts-filter")).toBe(field);
    press("Enter");
    expect(kept()).toEqual([{ command: "desk.palette.open" }, { command: "desk.windows.tile" }]);
    field.value = "zzz";
    field.dispatchEvent(new Event("input"));
    expect(root.querySelector(".shortcuts-note")?.textContent).toBe("Nothing matches “zzz”");
    press("Escape");
    expect(store.get().popover).toBeNull();
    expect(root.querySelector(".shortcuts-popover")).toBeNull();
    expect(focused()).toBe("shortcuts-add");
  });

  it("the arrows walk from the field to the rows and back", () => {
    const { root, button } = setup();
    button("shortcuts-add").click();
    press("ArrowDown");
    expect(focused()).toBe("choice-command:desk.palette.open");
    press("ArrowDown");
    expect(focused()).toBe("choice-command:endue.launcher.open");
    press("ArrowUp");
    press("ArrowUp");
    expect(focused()).toBe("shortcuts-filter");
    expect(root.querySelector(".shortcuts-popover")).not.toBeNull();
  });

  it("a right-click opens a shortcut's menu, which moves it and takes it off", () => {
    const { settings, store, root, button, kept } = setup();
    settings.set(SHORTCUTS, [
      { command: "desk.palette.open" },
      { app: "endue.notes" },
      { app: "endue.terminal" },
    ]);
    rightClick(button("shortcut-app:endue.notes"));
    expect(store.get().popover).toBe("shortcut-menu");
    const menu = root.querySelector<HTMLElement>(".shortcut-menu");
    expect(menu?.getAttribute("role")).toBe("menu");
    expect(menu?.getAttribute("aria-label")).toBe("Notes shortcut");
    expect(button("shortcut-app:endue.notes").getAttribute("aria-expanded")).toBe("true");
    expect(focused()).toBe("shortcut-menu-up");
    press("ArrowDown");
    expect(focused()).toBe("shortcut-menu-down");
    (document.activeElement as HTMLElement).click();
    expect(kept()).toEqual([
      { command: "desk.palette.open" },
      { app: "endue.terminal" },
      { app: "endue.notes" },
    ]);
    expect(store.get().popover).toBeNull();
    expect(focused()).toBe("shortcut-app:endue.notes");

    // Last on the bar, it moves no further down.
    rightClick(button("shortcut-app:endue.notes"));
    const down = root.querySelector<HTMLButtonElement>('[data-key="shortcut-menu-down"]');
    expect(down?.disabled).toBe(true);
    root.querySelector<HTMLElement>('[data-key="shortcut-menu-remove"]')?.click();
    expect(kept()).toEqual([{ command: "desk.palette.open" }, { app: "endue.terminal" }]);
    expect(focused()).toBe("shortcut-app:endue.terminal");
  });

  it("Shift+F10 on a shortcut opens its menu; Escape closes it back to the shortcut", () => {
    const { store, button } = setup();
    button("shortcut-command:desk.palette.open").focus();
    press("F10", { shiftKey: true });
    expect(store.get().popover).toBe("shortcut-menu");
    // Alone on the bar it moves nowhere: its first row that does something is Remove.
    expect(focused()).toBe("shortcut-menu-remove");
    press("Escape");
    expect(store.get().popover).toBeNull();
    expect(focused()).toBe("shortcut-command:desk.palette.open");
  });

  it("desk.shortcuts.add and .remove change the list; with nothing named they open the +", async () => {
    const { defined, store, kept } = setup();
    const add = defined.get("desk.shortcuts.add");
    const remove = defined.get("desk.shortcuts.remove");
    expect(add?.owner).toBe("desk");
    expect(typeof add?.title === "function" ? add.title() : add?.title).toBe("Add a shortcut");
    expect(await add?.run({ app: "endue.terminal" }, {})).toEqual({
      shortcuts: [{ command: "desk.palette.open" }, { app: "endue.terminal" }],
    });
    await remove?.run({ command: "desk.palette.open" }, {});
    expect(kept()).toEqual([{ app: "endue.terminal" }]);
    expect(() => add?.run({ app: "endue.notes", command: "x.y" }, {})).toThrow(/Name an app/);
    await add?.run({}, {});
    expect(store.get().popover).toBe("shortcuts");
    store.set({ popover: null });
    await remove?.run(undefined, {});
    expect(store.get().popover).toBe("shortcuts");
    // Terminal and eleven more fill the bar; a thirteenth is refused and says why.
    for (let i = 0; i < 11; i++) await add?.run({ app: `p.n${i}` }, {});
    expect(kept()).toHaveLength(12);
    expect(() => add?.run({ app: "endue.notes" }, {})).toThrow(
      "The bar holds 12 shortcuts at most",
    );
  });

  it("a shortcut whose app is gone stays, faint, and says why", () => {
    const { settings, button } = setup();
    settings.set(SHORTCUTS, [{ app: "endue.gone" }]);
    const gone = button("shortcut-app:endue.gone");
    expect(gone.hasAttribute("data-missing")).toBe(true);
    expect(gone.getAttribute("aria-label")).toBe("endue.gone · Not installed");
    // An app the desk has no icon for shows its letters.
    expect(gone.querySelector(".desk-app-mark")?.textContent).toBe("G");
  });

  it("speaks the desk's language", () => {
    const { store, root, button } = setup();
    store.set({ lang: "ko" });
    expect(root.querySelector(".shortcuts")?.getAttribute("aria-label")).toBe("바로가기");
    expect(button("shortcut-command:desk.palette.open").getAttribute("aria-label")).toBe("검색");
    expect(button("shortcuts-add").getAttribute("aria-label")).toBe("바로가기 추가");
  });
});
