/** Default keymap owned by the runtime, before app and personal bindings. */
import type { KeyBinding } from "@endue-ai/bridge";

export const DEFAULT_KEYS: Array<KeyBinding & { owner: string }> = [
  {
    key: "Enter",
    command: "desk.shell.talk",
    owner: "desk",
  },
  {
    key: "Mod+K",
    command: "desk.palette.open",
    owner: "desk",
  },
  {
    key: "Mod+Shift+P",
    command: "desk.palette.open",
    owner: "desk",
  },
  {
    key: "Escape",
    command: "desk.keys.quit",
    owner: "desk",
  },
  {
    key: "Mod+/",
    command: "desk.settings.keyboard",
    owner: "desk",
  },
  {
    key: "Mod+Shift+/",
    command: "desk.describe.open",
    owner: "desk",
  },
  {
    key: "Mod+B",
    command: "desk.buffers.switch",
    owner: "desk",
  },
  {
    key: "Mod+W",
    command: "desk.buffers.close",
    owner: "desk",
  },
  {
    key: "Mod+Alt+ArrowRight",
    command: "desk.buffers.next",
    owner: "desk",
  },
  {
    key: "Mod+Alt+ArrowLeft",
    command: "desk.buffers.previous",
    owner: "desk",
  },
  {
    key: "Control+Tab",
    command: "desk.display.focus-next",
    owner: "desk",
  },
  {
    key: "Control+Shift+Tab",
    command: "desk.display.focus-previous",
    owner: "desk",
  },
  {
    key: "Mod+O",
    command: "desk.files.open",
    owner: "desk",
  },
  {
    key: "Mod+S",
    command: "desk.files.save",
    owner: "desk",
  },
  {
    key: "Mod+Shift+O",
    command: "desk.files.recent",
    owner: "desk",
  },
  {
    key: "Mod+Shift+L",
    command: "desk.theme.toggle",
    owner: "desk",
  },
  {
    key: "Mod+Shift+N",
    command: "desk.notify.history",
    owner: "desk",
  },
  {
    key: "Mod+Shift+D",
    command: "desk.notify.dnd",
    owner: "desk",
  },
  {
    key: "Mod+Shift+M",
    command: "desk.profiles.switch",
    owner: "desk",
  },
  // A window's own keys (ADR 0777): what a Mac app's window answers, and a browser's elsewhere.
  // Each acts on the window in use, whatever app it shows; each can be changed in Settings ›
  // Keyboard, whose "Windows and tabs" group lists them (core/window-keys.ts).
  {
    key: "Mod+N",
    command: "desk.display.new-surface",
    owner: "desk",
  },
  {
    key: "Mod+T",
    command: "desk.display.new-tab",
    owner: "desk",
  },
  {
    key: "Mod+Shift+W",
    command: "desk.display.close-window",
    owner: "desk",
  },
  // ⇧⌘] and ⇧⌘[ on the Mac, as Safari, Chrome and Terminal; Ctrl+PageDown and PageUp elsewhere.
  {
    key: "Control+PageDown",
    mac: "Meta+Shift+]",
    command: "desk.display.next-tab",
    owner: "desk",
  },
  {
    key: "Control+PageUp",
    mac: "Meta+Shift+[",
    command: "desk.display.previous-tab",
    owner: "desk",
  },
  // ⌘1…⌘8 show the window's first eight tabs and ⌘9 its last. Elsewhere Ctrl+1…9 switch desktops
  // (apps/shell/app.json), so tabs take Alt+1…9, as Linux browsers do.
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    key: `Alt+${n}`,
    mac: `Meta+${n}`,
    command: `desk.display.tab-${n}`,
    owner: "desk",
  })),
  {
    key: "Alt+9",
    mac: "Meta+9",
    command: "desk.display.last-tab",
    owner: "desk",
  },
  // ⌃⌥↩, as window tools on the Mac maximize. Not ⌃⌘F: the menu bar's Enter Full Screen, which
  // AppKit adds, takes that one for the desk's own window.
  {
    key: "Control+Alt+Enter",
    command: "desk.display.maximize",
    owner: "desk",
  },
  {
    key: "Mod+]",
    command: "desk.display.focus-next",
    owner: "desk",
  },
  {
    key: "Mod+[",
    command: "desk.display.focus-previous",
    owner: "desk",
  },
  {
    key: "Mod+,",
    command: "desk.settings.open",
    owner: "desk",
  },
  // Settings › Apps from any desk (ADR 0187, ADR 0930): with the dock and the palette off, or
  // every app held off by init.yaml, this key is still the way back to turning apps on, and the
  // window is the runtime's own, so nothing has to be turned on first. ⇧⌘X is where VS Code keeps
  // its extensions.
  {
    key: "Mod+Shift+X",
    command: "desk.settings.apps",
    owner: "desk",
  },
  // Arranging windows (ADR 0116). G for the grid: Control+Alt+T opens a terminal on GNOME, and
  // create-app's policy template binds Mod+Alt+T.
  {
    key: "Mod+Alt+G",
    command: "desk.windows.tile",
    owner: "desk",
  },
  {
    key: "Mod+Alt+C",
    command: "desk.windows.cascade",
    owner: "desk",
  },
  {
    key: "Mod+Alt+S",
    command: "desk.windows.spread",
    owner: "desk",
  },
  {
    key: "Mod+Alt+Z",
    command: "desk.windows.restore-arrangement",
    owner: "desk",
  },
];
