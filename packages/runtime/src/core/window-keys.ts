/**
 * A window's own keys (ADR 0777): the commands Settings › Keyboard lists together as "Windows and
 * tabs", in the order it lists them, so a person finds them in one place to change them, and the
 * group a window's menu opens there. Their default keys are in `core/keys.ts`.
 */

/** How many tabs have a command of their own by place (⌘1…⌘8); ⌘9 is the last tab's. */
export const TABS_BY_NUMBER = 8;

/** The group's id in Settings › Keyboard: `desk.settings.keyboard { group }` opens there. */
export const WINDOW_KEYS_GROUP = "windows";

/** The commands of the group, in its order. */
export const WINDOW_KEY_COMMANDS: readonly string[] = [
  "desk.display.new-surface",
  "desk.display.new-tab",
  "desk.buffers.close",
  "desk.display.close-tab",
  "desk.display.close-window",
  "desk.display.next-tab",
  "desk.display.previous-tab",
  ...Array.from({ length: TABS_BY_NUMBER }, (_, i) => `desk.display.tab-${i + 1}`),
  "desk.display.last-tab",
  "desk.display.maximize",
  "desk.windows.put-away",
  "desk.display.focus-next",
  "desk.display.focus-previous",
];
