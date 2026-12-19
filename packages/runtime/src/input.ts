/**
 * Keyboard shortcut routing: the focused surface's keymap first, then the global keymap. A key is a
 * sequence of chords (ADR 0118); the pending prefix lives in `sequences/router.ts`.
 */
import { comboOf, type KeyLike, MODIFIER_KEYS, type Platform } from "./sequences/chord";
import { canonicalSequence, chordsOf, formatSequence } from "./sequences/parse";
import { type Handler, SequenceRouter } from "./sequences/router";

export { comboOf, type KeyLike, type Platform } from "./sequences/chord";

/** What presses a control with the focus: a binding of these keys runs only where the focus is on
 * no control, the desk itself (ADR 0771). */
const PRESS_KEYS = new Set(["Enter", " "]);
/** A control that does something when Enter or Space presses it, or a row of a list that does. */
const CONTROL =
  'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="treeitem"], [role="row"], [role="gridcell"], [tabindex]:not([tabindex="-1"])';
/** A field: it keeps plain keys, and the focus a press elsewhere on the desk leaves it. */
const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable=false])";

/**
 * Take the focus off the control of `doc` that holds it, as a press on a page's empty background
 * does: the desk's sweep cancels that press's default (no native selection may start), so without
 * this the button pressed last would keep Enter on the desk instead of the talk line (ADR 0771). A
 * field keeps its focus.
 */
export function releaseControl(doc: Document): void {
  const active = doc.activeElement;
  if (active instanceof HTMLElement && active.matches(CONTROL) && !active.closest(EDITABLE))
    active.blur();
}

/** Route window keys while leaving composition, plain text editing and a control's own Enter and
 * Space to their controls. */
export function listenForShortcuts(win: Window, shortcuts: ShortcutRouter): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    // The element with the focus, also inside a component's shadow root, where the window sees
    // only the component (a session group's button in a local agent's view).
    const target = (event.composedPath()[0] ?? event.target) as Element | null;
    const editable = target?.closest?.(EDITABLE);
    // While a prefix is pending the next key is the desk's, typed in a field or not.
    const pending = shortcuts.sequences.pending.length > 0;
    const plain = !(event.metaKey || event.ctrlKey || event.altKey);
    if (editable && !pending && plain && event.key !== "Escape") return;
    if (plain && !pending && PRESS_KEYS.has(event.key) && target?.closest?.(CONTROL)) return;
    if (shortcuts.handle(event)) event.preventDefault();
  };
  win.addEventListener("keydown", onKey);
  return () => win.removeEventListener("keydown", onKey);
}

/** Guess the platform from the browser; tests pass it explicitly. */
export function detectPlatform(): Platform {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  return /Mac|iPhone|iPad/.test(nav?.platform ?? nav?.userAgent ?? "") ? "mac" : "other";
}

/** "Mod+Shift+k" → "Meta+Shift+K" on macOS; a sequence chord by chord: "Meta+K Meta+S". */
export function canonical(combo: string, platform: Platform): string {
  return canonicalSequence(combo, platform);
}

/** How a canonical key reads: "⇧⌘K" on macOS, "Ctrl+Shift+K" elsewhere; "⌘K ⌘S" for a sequence. */
export function formatCombo(combo: string, platform: Platform): string {
  return formatSequence(combo, platform);
}

export class ShortcutRouter {
  readonly #platform: Platform;
  readonly #sequences = new SequenceRouter();
  #focused: string | null = null;

  constructor(options: { platform: Platform }) {
    this.#platform = options.platform;
  }

  get platform(): Platform {
    return this.#platform;
  }

  /** The pending prefix, its listeners and its timeout. */
  get sequences(): SequenceRouter {
    return this.#sequences;
  }

  /** Bind a key such as "Mod+K" or "Mod+K Mod+S" (Mod is Meta on macOS, Control elsewhere).
   * Returns an unbind. */
  bind(combo: string, handler: Handler, options: { surface?: string } = {}): () => void {
    const chords = chordsOf(canonical(combo, this.#platform));
    return this.#sequences.bind(chords, handler, options.surface);
  }

  /** Hand the next key to `handler` instead of its binding (desk.describe.open waits for one this
   * way): a whole sequence when its first chords are a prefix. Returns a function that stops. */
  captureNext(handler: (combo: string) => void): () => void {
    return this.#sequences.captureNext(handler);
  }

  focus(surface: string | null): void {
    this.#focused = surface;
  }

  get focused(): string | null {
    return this.#focused;
  }

  /** Run the handler bound to this key press, or wait for the next chord. Returns whether the key
   * was the desk's. */
  handle(event: KeyLike): boolean {
    if (MODIFIER_KEYS.has(event.key)) return false;
    // A chord still held and repeating is not the next key of a sequence or a capture.
    const waiting = this.#sequences.pending.length > 0 || this.#sequences.capturing;
    if (waiting && event.repeat) return true;
    return this.#sequences.press(comboOf(event), this.#focused);
  }
}
