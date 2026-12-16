// Which keys the terminal keeps for the shell and which it hands to the desk's keymap or the
// clipboard. Inside a terminal Control chords and Escape belong to the shell, so the desk's own
// chords are listed here and stay reachable; a setting adds more. No DOM: the view asks with the
// key press, and the tests ask directly.

/** @typedef {import("./shell.js").Platform} Platform */
/**
 * @typedef {{ key: string, metaKey: boolean, ctrlKey: boolean, altKey: boolean, shiftKey: boolean }} KeyPress
 * @typedef {"terminal" | "desk" | "copy" | "paste" | "find" | { type: string } | { pane: import("./layout.js").Direction }} Decision
 *   `type`: the shell's, as this text instead of xterm's own sequence for the key. `pane`: the
 *   focus to the pane beside, that way.
 */

/**
 * Option and an arrow on macOS move a word, as Terminal.app and iTerm2 send them (ESC b, ESC f);
 * xterm 6 sends the modified arrows (ESC [1;3D), which a stock zsh or bash types as text (#160).
 * @type {Record<string, string>}
 */
const MAC_TYPED = { "Alt+ArrowLeft": "\x1bb", "Alt+ArrowRight": "\x1bf" };

/**
 * The focus to the pane beside (issue 315), the terminal's own keys: Mod, Shift and an arrow. They
 * are not the desk's, since in every other text field they select to the line's or the text's end
 * (⇧⌘← on macOS, Control+Shift+← elsewhere): bound desk-wide, they took that from every app and
 * opened the terminal's window (ADR 0783).
 * @type {Record<string, import("./layout.js").Direction>}
 */
const PANE_KEYS = {
  "Mod+Shift+ArrowLeft": "left",
  "Mod+Shift+ArrowRight": "right",
  "Mod+Shift+ArrowUp": "up",
  "Mod+Shift+ArrowDown": "down",
};

/**
 * The desk's chords that a terminal never swallows, as the core and the shell bind them. Mod is
 * Meta on macOS and Control elsewhere, as in the runtime's keymap.
 */
export const DESK_KEYS = Object.freeze([
  "Mod+K",
  "Mod+Shift+P",
  "Mod+/",
  "Mod+,",
  // desk.describe.open; with Shift held the browser names the key "?", so both forms reach the desk.
  "Mod+Shift+/",
  "Mod+Shift+?",
  "Mod+B",
  "Mod+W",
  "Mod+Alt+ArrowRight",
  "Mod+Alt+ArrowLeft",
  "Mod+N",
  // A window's New tab and Close window (ADR 0777). Ctrl+D is the shell's end of input again.
  "Mod+T",
  "Mod+Shift+W",
  "Mod+Alt+D",
  // Arranging windows (ADR 0116): tile, cascade, spread, restore.
  "Mod+Alt+G",
  "Mod+Alt+C",
  "Mod+Alt+S",
  "Mod+Alt+Z",
  "Mod+]",
  "Mod+[",
  "Mod+O",
  "Mod+Shift+O",
  "Mod+S",
  "Mod+Shift+L",
  "Mod+Shift+N",
  "Mod+Shift+D",
  "Mod+Shift+M",
  "Mod+Shift+T",
  // The Apps list (desk.apps.open for endue.sidebar), which brings apps back (#163).
  "Mod+Shift+X",
  "Control+`",
  "Control+Tab",
  "Control+Shift+Tab",
  // A window's tabs (ADR 0270): the next and the previous one.
  "Control+PageDown",
  "Control+PageUp",
  // The desktops: ⌃1…⌃9 on macOS, Ctrl+1…9 elsewhere (ADR 0777). On macOS ⌘1…⌘9 and ⇧⌘] [, a
  // window's tabs, are Command chords, which all go to the desk.
  "Control+1",
  "Control+2",
  "Control+3",
  "Control+4",
  "Control+5",
  "Control+6",
  "Control+7",
  "Control+8",
  "Control+9",
  // Split panes (issue 315): split right and down, and the focus to the pane beside. On macOS
  // ⌘⇧\ is the desktops overview, so split down is ⌃⌘\ (⌘⇧↩ is the Database editor's run-script
  // key, which a desk-wide key would take from it). Elsewhere Control+\ is the shell's quit, so
  // splits take Alt too; with Shift the browser names \ as |.
  "Meta+\\",
  "Meta+Control+\\",
  "Control+Alt+\\",
  "Control+Alt+Shift+\\",
  "Control+Alt+Shift+|",
  // A window's Maximize or restore (ADR 0777).
  "Control+Alt+Enter",
]);

/**
 * The desk's chords outside macOS only: a window's tabs by place, Alt+1…9 (ADR 0777). On macOS
 * those are ⌘1…⌘9, and Option and a digit stays the shell's typed character.
 */
export const DESK_KEYS_ELSEWHERE = Object.freeze([
  "Alt+1",
  "Alt+2",
  "Alt+3",
  "Alt+4",
  "Alt+5",
  "Alt+6",
  "Alt+7",
  "Alt+8",
  "Alt+9",
]);

const MODIFIERS = ["Meta", "Control", "Alt", "Shift"];
/** @type {Record<string, string>} */
const ALIASES = { Ctrl: "Control", Cmd: "Meta", Option: "Alt" };
/** Modifiers, each followed by +, then the key (which may itself be +). */
const COMBO = /^((?:(?:Mod|Meta|Control|Ctrl|Cmd|Alt|Option|Shift)\+)*)(.+)$/u;

/** A press as the runtime's keymap names it: modifiers in a fixed order, a single character upper-cased. */
export function comboOf(/** @type {KeyPress} */ press) {
  const held = [press.metaKey, press.ctrlKey, press.altKey, press.shiftKey];
  const key =
    press.key === " " ? "Space" : press.key.length === 1 ? press.key.toUpperCase() : press.key;
  return [...MODIFIERS.filter((_, i) => held[i]), key].join("+");
}

/**
 * A combo as people write it (Mod, Ctrl, Cmd, Option) in the form `comboOf` produces on `platform`.
 * @param {string} combo
 * @param {Platform} platform
 */
export function canonical(combo, platform) {
  const match = COMBO.exec(combo.trim());
  const names = (match?.[1] ?? "").split("+").filter(Boolean);
  const key = match?.[2] ?? combo.trim();
  const mods = new Set(
    names.map((name) =>
      name === "Mod" ? (platform === "mac" ? "Meta" : "Control") : (ALIASES[name] ?? name),
    ),
  );
  return comboOf({
    key,
    metaKey: mods.has("Meta"),
    ctrlKey: mods.has("Control"),
    altKey: mods.has("Alt"),
    shiftKey: mods.has("Shift"),
  });
}

/**
 * Who gets a key pressed in a terminal. The desk's chords (and the setting's) go to the desk. On
 * macOS every other Command chord goes to the desk too, apart from Command+C over a selection and
 * Command+V, which are the clipboard's, and Command+F, the terminal's search; elsewhere
 * Control+Shift+C and Control+Shift+V are the clipboard's, as is Control+C over a selection and
 * Control+V, and Control+Shift+F is search. Mod, Shift and an arrow move the focus to the pane
 * beside (PANE_KEYS). Everything else, Escape and Control chords included, is the shell's;
 * Option+← and Option+→ on macOS as the words they move by (MAC_TYPED).
 * @param {KeyPress} press
 * @param {{ platform: Platform, deskKeys?: readonly string[], hasSelection?: boolean }} context
 * @returns {Decision}
 */
export function decide(press, { platform, deskKeys = [], hasSelection = false }) {
  const combo = comboOf(press);
  const elsewhere = platform === "mac" ? [] : DESK_KEYS_ELSEWHERE;
  const toDesk = [...DESK_KEYS, ...elsewhere, ...deskKeys].some(
    (chord) => canonical(chord, platform) === combo,
  );
  if (toDesk) return "desk";
  const pane = Object.entries(PANE_KEYS).find(([chord]) => canonical(chord, platform) === combo);
  if (pane) return { pane: pane[1] };
  const letter = press.key.length === 1 ? press.key.toLowerCase() : "";
  if (platform === "mac") {
    const typed = MAC_TYPED[combo];
    if (typed) return { type: typed };
    if (!press.metaKey) return "terminal";
    if (press.altKey || press.shiftKey) return "desk";
    if (letter === "c" && hasSelection) return "copy";
    if (letter === "v") return "paste";
    if (letter === "f") return "find";
    return "desk";
  }
  if (!press.ctrlKey || press.altKey || press.metaKey) return "terminal";
  if (press.shiftKey) {
    return letter === "c"
      ? "copy"
      : letter === "v"
        ? "paste"
        : letter === "f"
          ? "find"
          : "terminal";
  }
  if (letter === "c" && hasSelection) return "copy";
  if (letter === "v") return "paste";
  return "terminal";
}

/**
 * What xterm asks before it handles a key: true lets the terminal take it, false leaves it to the
 * browser, and so to the desk. `decide` says what the key is.
 * @param {{
 *   actions: {
 *     key(press: KeyPress, hasSelection: boolean): Decision, input(id: string, data: string): unknown,
 *     pane?(direction: import("./layout.js").Direction): unknown,
 *   },
 *   copy(): unknown, find(): unknown,
 * }} deps
 */
export function keyHandler({ actions, copy, find }) {
  return (
    /** @type {string} */ id,
    /** @type {import("./vendor/xterm.mjs").Terminal} */ term,
    /** @type {KeyboardEvent} */ event,
  ) => {
    if (event.type !== "keydown") return true;
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    const decision = actions.key({ key, metaKey, ctrlKey, altKey, shiftKey }, term.hasSelection());
    if (typeof decision === "object" && "pane" in decision) {
      event.preventDefault();
      actions.pane?.(decision.pane);
      return false;
    }
    if (typeof decision === "object") {
      // The shell's key as text of the terminal's own (keys.js): ⌥← and ⌥→ on macOS.
      event.preventDefault();
      actions.input(id, decision.type);
      return false;
    }
    switch (decision) {
      case "desk":
      case "paste":
        // Not prevented: the SDK hands a chord on to the desk's keymap, and the browser pastes into
        // the terminal's text area itself (the paste guard below catches it).
        return false;
      case "copy":
        copy();
        event.preventDefault();
        return false;
      case "find":
        event.preventDefault();
        find();
        return false;
      default:
        return true;
    }
  };
}
