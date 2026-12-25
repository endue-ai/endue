// The input-latency probe. A key goes in the way the person's keys do where the desk has a
// compositor: handed to it as winit hands it the OS's (`compositor_input`, `feedKeys`), it reaches
// the shell page through the desk's own input, and the desk's keys (its keymap's) relayed from the
// window in use as a `desk:key` message. It is timed in the shell page from when it went in (the
// probe's `fedAt`) to the animation frame after the one in which its change was first seen, by when
// that change was painted. The OS's own input path before the compositor is not in the number.
//
// Where the desk has no compositor, chromedriver hands the shell page the key straight, timed from
// its keydown there (its `timeStamp`). Such a key never passes the desk's input, so the desk's
// frame clock does not hear it: a shell page at rest paints its change only once it asks for
// frames, about 50 ms on (#1583). And it reaches the page only while the page itself has the
// keyboard: with an app surface's place focused (ADR 0160), the key goes to the surface, whose SDK
// forwards it to the desk as a `desk:key` message from that surface's host, with no keydown in the
// shell page to time. So each press first takes the keyboard, and a press that still went through a
// surface is named and pressed again.
//
// takeKeyboard, armProbe, feedKeys, readProbe and talkLineOpen run in the shell page:
// support/probe.ts hands each one whole to browser.execute, so they use the page's globals only,
// never a name from this module or an import. Unit tested in probe.test.ts (jsdom).

/**
 * What a key is expected to change: the palette's key (Mod+K) opens the desk's talk line, where the
 * desk is searched (ADR 0732), or the focus moved.
 */
export type Change = "palette" | "focus";

/** What an armed probe saw (window.__deskProbe). */
export interface Probe {
  /** From the key going in (or its keydown in the shell page) to the frame after its change. */
  ms?: number;
  /** The surface whose frame had the keyboard: the key reached the desk through it, untimed. */
  frame?: string;
  /** When `feedKeys` handed the compositor the key, on the shell page's clock. */
  fedAt?: number;
}

/**
 * Give the keyboard to the shell page; the surface whose place kept it, or null. The body takes the
 * focus, focusable for that moment (as packages/runtime/src/frames/settle.ts does).
 */
export function takeKeyboard(): string | null {
  const { body } = document;
  const tabbable = body.hasAttribute("tabindex");
  if (!tabbable) body.tabIndex = -1;
  body.focus({ preventScroll: true });
  if (!tabbable) body.removeAttribute("tabindex");
  const place = document.activeElement?.closest("[data-surface-host]");
  if (!place) return null;
  return place.closest("[data-surface]")?.getAttribute("data-surface") ?? "an app";
}

/**
 * Get ready for the next key that is not a bare modifier: time it if the shell page hears it, or
 * name the frame it went through once its change showed (so it can be undone and pressed again).
 */
export function armProbe(change: Change): void {
  const probe: Probe = {};
  (window as unknown as { __deskProbe: Probe }).__deskProbe = probe;
  const before = document.activeElement;
  const changed =
    change === "palette"
      ? () => document.querySelector<HTMLElement>(".talk-pill")?.dataset.state === "edit"
      : () => document.activeElement !== before;
  const modifier = (key: unknown) => ["Control", "Shift", "Alt", "Meta"].includes(String(key));
  const once = (seen: (painted: number) => void) => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("message", onMessage, true);
    const watch = () => requestAnimationFrame(changed() ? seen : watch);
    requestAnimationFrame(watch);
  };
  const onKey = (event: KeyboardEvent) => {
    if (modifier(event.key)) return;
    // When the key went in; else when the event arrived, or should its clock ever not be the
    // page's, when it is handled.
    const handled = performance.now();
    const arrived = event.timeStamp > 0 && event.timeStamp <= handled ? event.timeStamp : handled;
    const start = probe.fedAt ?? arrived;
    once((painted) => {
      probe.ms = painted - start;
    });
  };
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; key?: { key?: unknown } } | null;
    if (data?.type !== "desk:key" || modifier(data.key?.key)) return;
    // A surface's message comes from its host (packages/runtime/src/pages/remote.ts).
    const host = /^desk-app-surface:\/\/([^/?#]+)/.exec(event.origin)?.[1];
    const place = host ? document.querySelector(`[data-surface-host="${host}"]`) : null;
    const surface = place?.closest("[data-surface]")?.getAttribute("data-surface");
    // The compositor relays the desk's keys from the window in use, as it does the person's: a key
    // it was handed is timed. One a frame forwarded on its own is named, to be pressed again.
    const fedAt = probe.fedAt;
    once((painted) => {
      if (fedAt === undefined) probe.frame = surface ?? "an app";
      else probe.ms = painted - fedAt;
    });
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("message", onMessage, true);
}

/**
 * Hand the compositor `events` as winit hands it the OS's (`compositor_input`, development builds),
 * and note when on the armed probe; its answer is not passed on to the page. False, sending
 * nothing, where the page has no native channel or no armed probe.
 */
export function feedKeys(events: unknown[]): boolean {
  type Native = { send(text: string): void; onMessage: (text: string) => void };
  const native = (window as unknown as { __deskNative?: Native }).__deskNative;
  const probe = (window as unknown as { __deskProbe?: Probe }).__deskProbe;
  if (!native || !probe) return false;
  const id = 990_000 + Math.floor(Math.random() * 9_999);
  const original = native.onMessage;
  native.onMessage = (text: string) => {
    if ((JSON.parse(text) as { id?: unknown }).id !== id) return original(text);
    native.onMessage = original;
  };
  probe.fedAt = performance.now();
  native.send(JSON.stringify({ id, cmd: "compositor_input", args: { logical: true, events } }));
  return true;
}

/** The modifiers the compositor's events name, by WebDriver's key names. */
const MODIFIERS: Record<string, string> = {
  Control: "ctrl",
  Shift: "shift",
  Alt: "alt",
  Meta: "meta",
};

/**
 * `keys` (WebDriver's names: modifiers held, then keys pressed in turn) as the compositor's input
 * events: the modifiers down, each other key down and up, the modifiers up.
 */
export function keyEvents(keys: string[]): unknown[] {
  const held = keys.filter((key) => key in MODIFIERS);
  const mods = (down: boolean) => ({
    type: "modifiers",
    ...Object.fromEntries(held.map((key) => [MODIFIERS[key], down])),
  });
  const code = (key: string) => (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key);
  const presses = keys
    .filter((key) => !(key in MODIFIERS))
    .flatMap((key) =>
      [true, false].map((pressed) => ({ type: "key", key, code: code(key), pressed })),
    );
  return [mods(true), ...presses, mods(false)];
}

/** What the armed probe saw so far. */
export function readProbe(): Probe {
  return (window as unknown as { __deskProbe?: Probe }).__deskProbe ?? {};
}

/** Whether the desk's talk line is open for typing (armProbe looks for the same state). */
export function talkLineOpen(): boolean {
  return document.querySelector<HTMLElement>(".talk-pill")?.dataset.state === "edit";
}

/** How many times a key that went through a frame is pressed again. */
export const PRESS_AGAIN = 2;

/**
 * Press until the shell page times a press: its time, and the frames the presses before it went
 * through. `press` presses once and undoes what the key changed, so it can run again.
 */
export async function pressUntilTimed(
  press: () => Promise<Probe>,
  what: string,
): Promise<{ ms: number; throughFrames: string[] }> {
  const throughFrames: string[] = [];
  for (let n = 0; n <= PRESS_AGAIN; n++) {
    const probe = await press();
    if (typeof probe.ms === "number") return { ms: probe.ms, throughFrames };
    throughFrames.push(probe.frame ?? "an app");
  }
  const last = throughFrames[throughFrames.length - 1];
  throw new Error(
    `${what}: the key went to ${last}'s frame, not the shell page, ${throughFrames.length} times`,
  );
}
