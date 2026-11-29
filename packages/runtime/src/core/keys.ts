/** Default keymap owned by the runtime, before app and personal bindings. */
import type { KeyBinding } from "@endue-ai/bridge";

export const DEFAULT_KEYS: Array<KeyBinding & { owner: string }> = [
  {
    key: "Alt+Space",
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
  {
    key: "Mod+N",
    command: "desk.display.new-surface",
    owner: "desk",
  },
  {
    key: "Mod+D",
    command: "desk.display.new-tab",
    owner: "desk",
  },
  {
    key: "Control+PageDown",
    command: "desk.display.next-tab",
    owner: "desk",
  },
  {
    key: "Control+PageUp",
    command: "desk.display.previous-tab",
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
    key: "Control+1",
    command: "desk.shell.desktop-1",
    owner: "desk",
  },
  {
    key: "Control+2",
    command: "desk.shell.desktop-2",
    owner: "desk",
  },
  {
    key: "Control+3",
    command: "desk.shell.desktop-3",
    owner: "desk",
  },
  {
    key: "Control+4",
    command: "desk.shell.desktop-4",
    owner: "desk",
  },
  {
    key: "Mod+,",
    command: "desk.settings.open",
    owner: "desk",
  },
  // The Apps list from any desk (ADR 0187): with the dock and the palette off, or every app
  // held off by init.yaml, this key is still the way back to turning apps on. desk.apps.open
  // turns the list on when it is off. ⇧⌘X is where VS Code keeps its extensions.
  {
    key: "Mod+Shift+X",
    command: "desk.apps.open",
    args: { app: "endue.sidebar" },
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
