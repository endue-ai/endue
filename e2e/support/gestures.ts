// The person's pointer and keys on the desk, in the window's CSS pixels, for the windows-* specs
// (#82). Points come from desk.windows.list's rects and the chrome's metrics below, never from the
// page. Clicks, the wheel, drags, their release and keys go through the compositor's own input
// (`compositor_input`, support/compositor.ts), as the person's do: desk-wm moves, resizes, snaps and
// pans the windows (#80, ADR 0153), and a window's chrome and its own views lie in a page of its own
// (ADR 0201), which a WebDriver action in the desk's page never reaches; the composed frames are the
// screen. A drag can be held (`hold`) so a spec looks at the desk mid-drag, then `release`d.
import { browser } from "@wdio/globals";
import { feed, keyPress } from "./compositor";
import { composedFrame } from "./pixels";
import { type Desk, onScreen, type Rect, rectOf } from "./windows";

export type Point = { x: number; y: number };

/** WebDriver's key codes for the keys the specs press. */
export const KEY = {
  shift: "",
  control: "",
  alt: "",
  meta: "",
  escape: "",
  tab: "",
  enter: "",
  left: "",
  right: "",
} as const;

/** The desk's Mod: Command on macOS, Control elsewhere (input.ts). */
export const MOD = process.platform === "darwin" ? KEY.meta : KEY.control;

/**
 * Where the shell draws a window's chrome today (`surface/title-bar.ts`, `surface.css`, ADR 0255): a
 * 36 px title bar, its tools 24 px wide every 26 px from 21 px inside the right edge, and the
 * resize grips along the edges (6 px) and in the corners (16 px). The compositor's chrome keeps them
 * (#81). A window that shows one app has three tools: the window menu, Pop out and Close; a
 * window of several tabs and one of the desk's own views have no pop-out (#235), so their window
 * menu sits one place nearer the edge (`toolAt`'s `popOut`). New tab, Floating mode, Pin and Put
 * in drawer are rows of the window menu (`fromMenu`); `putAway` runs the drawer's command (#280).
 */
export const TITLE_BAR = 36;
const TOOLS = ["close", "pop-out", "menu"] as const;
export type Tool = (typeof TOOLS)[number];
/** The window menu's rows of its own, above its "Move to" rows (`desktops/window-rows.ts`). */
export type MenuRow = "new-tab" | "maximize" | "floating" | "pin" | "drawer";
export type Grip = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

/** A point on a window's title bar, `dx` from its left edge (past its icon by default). */
export const titleAt = (w: Rect, dx = 80): Point => ({ x: w.x + dx, y: w.y + TITLE_BAR / 2 });

/**
 * The middle of one of a window's title bar tools: `popOut` false for a window with no pop-out
 * tool (a window of several tabs, or one of the desk's own views).
 */
export const toolAt = (w: Rect, tool: Tool, popOut = true): Point => {
  const place = TOOLS.indexOf(tool);
  return {
    x: w.x + w.w - 21 - 26 * (popOut || place === 0 ? place : place - 1),
    y: w.y + TITLE_BAR / 2,
  };
};

/** The middle of row `row` of the window menu if it shows within `ms`: in the desk's page. */
async function rowWithin(row: MenuRow, ms: number): Promise<Point | null> {
  let at: Point | null = null;
  await browser
    .waitUntil(
      async () => {
        at = await browser.execute((key: string) => {
          const r = document
            .querySelector(`.desktops-menu [data-key="${key}"]`)
            ?.getBoundingClientRect();
          return r?.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
        }, `menu-${row}`);
        return at !== null;
      },
      { timeout: ms },
    )
    .catch(() => undefined);
  return at;
}

/**
 * The middle of row `row` of the window menu once it shows: in the desk's page, over every window
 * (the `desk.overlays` part), where its tool opened it.
 */
export async function menuRowAt(row: MenuRow): Promise<Point> {
  const at = await rowWithin(row, 5_000);
  if (!at) throw new Error(`the window menu's ${row} never showed`);
  return at;
}

/**
 * Row `row` of window `w`'s menu, as the person runs it: a press on the window menu's tool, then
 * one on the row (`press`: a spec's own click). `popOut` as `toolAt`'s. A press right after the
 * window opened can come before its own page shows it (ADR 0201), and reach nothing: the tool is
 * pressed again while no menu shows, as a person would.
 */
export async function fromMenu(
  w: Rect,
  row: MenuRow,
  popOut = true,
  press: (p: Point) => Promise<void> = click,
): Promise<void> {
  for (let tries = 1; ; tries++) {
    await press(toolAt(w, "menu", popOut));
    const at = await rowWithin(row, 2_000);
    if (at) return press(at);
    if (tries === 3) throw new Error(`the window menu's ${row} never showed`);
  }
}

/** The middle of one of a window's resize grips. */
export function gripAt(w: Rect, grip: Grip): Point {
  const x = grip.includes("w") ? w.x + 9 : grip.includes("e") ? w.x + w.w - 9 : w.x + w.w / 2;
  const y = grip.includes("n") ? w.y + 9 : grip.includes("s") ? w.y + w.h - 9 : w.y + w.h / 2;
  // An edge's grip is 6 px thick at the very edge.
  if (grip === "e") return { x: w.x + w.w - 4, y };
  if (grip === "w") return { x: w.x + 4, y };
  if (grip === "n") return { x, y: w.y + 4 };
  if (grip === "s") return { x, y: w.y + w.h - 4 };
  return { x, y };
}

/**
 * The drawer's button, in the strip under the canvas map (`shell/MapStrip.ts`, ADR 0253): it opens
 * the drawer's list. The strip follows the map's width, so the desk's page says where it lies.
 */
export async function drawerButtonAt(): Promise<Point> {
  const at = await browser.execute(() => {
    const r = document.querySelector(".map-strip .drawer-button")?.getBoundingClientRect();
    return r?.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  });
  if (!at) throw new Error("the desk has no drawer button");
  return at;
}

/** The middle of a window's body, under its title bar. */
export const bodyAt = (w: Rect): Point => ({
  x: w.x + w.w / 2,
  y: w.y + TITLE_BAR + (w.h - TITLE_BAR) / 2,
});

/** The compositor's input events (`compositor_input`): moves, the primary button, Shift, keys. */
const toward = (p: Point) => ({ type: "pointerMoved", x: Math.round(p.x), y: Math.round(p.y) });
const button = (pressed: boolean) => ({ type: "pointerButton", button: "left", pressed });
const shift = (on: boolean) => ({ type: "modifiers", shift: on });
const ESCAPE = [
  { type: "key", key: "Escape", code: "Escape", pressed: true },
  { type: "key", key: "Escape", code: "Escape", pressed: false },
];

/** The same straight path as compositor events. */
const line = (from: Point, to: Point, n: number) =>
  Array.from({ length: n }, (_, i) =>
    toward({
      x: from.x + ((to.x - from.x) * (i + 1)) / n,
      y: from.y + ((to.y - from.y) * (i + 1)) / n,
    }),
  );

export interface DragOptions {
  /** Moves between the two points (8 by default). */
  steps?: number;
  /** Keys held through the drag: Shift pans the canvas. */
  keys?: string[];
  /** Leave the button down at `to`: `release` lets go. */
  hold?: boolean;
}

/** Press at `from`, move to `to` and let go (unless `hold`). */
export async function drag(from: Point, to: Point, options: DragOptions = {}): Promise<void> {
  const { steps: n = 8, keys = [], hold = false } = options;
  const held = keys.includes(KEY.shift);
  const events = [
    toward(from),
    ...(held ? [shift(true)] : []),
    button(true),
    ...line(from, to, n),
    ...(hold ? [] : [button(false)]),
    ...(held && !hold ? [shift(false)] : []),
  ];
  await feed(events);
}

/**
 * One drag through `stops`, resting `rest` ms at each, then `last` pressed (Escape) before the
 * button lets go. The composed frame is read again and again while the pointer rests at each stop;
 * the frames come back in order, PNGs, for the spec to find the states the desk went through.
 */
export async function walk(
  from: Point,
  stops: Point[],
  { rest = 700, last }: { rest?: number; last?: string } = {},
): Promise<Buffer[]> {
  const frames: Buffer[] = [];
  const film = async (ms: number) => {
    const until = Date.now() + ms;
    do frames.push(await composedFrame());
    while (Date.now() < until);
  };
  await feed([toward(from), button(true)]);
  let here = from;
  for (const stop of stops) {
    await feed(line(here, stop, 6));
    here = stop;
    await film(rest);
  }
  if (last === KEY.escape) {
    await feed(ESCAPE);
    await film(200);
  }
  await feed([button(false)]);
  return frames;
}

/** Let go of a held drag where the pointer is, and forget every held input. */
export async function release(): Promise<void> {
  await feed([button(false), shift(false)]);
  await browser.releaseActions();
}

/** A click, or `count` clicks in a row (2: a double-click). */
export async function click(p: Point, count = 1): Promise<void> {
  // Through the compositor, as the person's: a window's chrome lies in a page of its own (ADR
  // 0201), where an action in the desk's page's viewport never reaches.
  // The compositor takes them whatever the desk draws, as it takes a drag's.
  const one = [button(true), button(false)];
  await feed([toward(p), ...Array.from({ length: count }, () => one).flat()]);
}

/**
 * The compositor's key, code and text for each named key of `KEY`: Enter types "\r", which
 * activates a focused button, as a keyboard's does.
 */
const NAMED: Record<string, [string, string, string?]> = {
  [KEY.escape]: ["Escape", "Escape"],
  [KEY.tab]: ["Tab", "Tab"],
  [KEY.enter]: ["Enter", "Enter", "\r"],
  [KEY.left]: ["ArrowLeft", "ArrowLeft"],
  [KEY.right]: ["ArrowRight", "ArrowRight"],
};
/** The modifier each of `KEY`'s stands for. */
const MODIFIER: Record<string, "shift" | "ctrl" | "alt" | "meta"> = {
  [KEY.shift]: "shift",
  [KEY.control]: "ctrl",
  [KEY.alt]: "alt",
  [KEY.meta]: "meta",
};
const PUNCTUATION: Record<string, string> = {
  " ": "Space",
  ".": "Period",
  ",": "Comma",
  "-": "Minus",
  "'": "Quote",
  "/": "Slash",
};
/** The DOM code of a character typed on a US layout. */
const codeOf = (ch: string) =>
  PUNCTUATION[ch] ?? (/\d/.test(ch) ? `Digit${ch}` : `Key${ch.toUpperCase()}`);

/**
 * Press keys together, as a chord (`chord(MOD, "n")`), without letting go of a held button: through
 * the compositor, which hands them to what has the keys (a window's own page, ADR 0201, or an
 * app) and runs the desk's own; Escape cancels desk-wm's drag first.
 */
export async function chord(...keys: string[]): Promise<void> {
  const mods = { shift: false, ctrl: false, alt: false, meta: false };
  const pressed: string[] = [];
  for (const k of keys) {
    const modifier = MODIFIER[k];
    if (modifier) mods[modifier] = true;
    else pressed.push(k);
  }
  const held = mods.shift || mods.ctrl || mods.alt || mods.meta;
  const typing = !mods.ctrl && !mods.meta && !mods.alt;
  const presses = pressed.flatMap((k) => {
    const named = NAMED[k];
    if (named) return keyPress(named[0], named[1], typing ? named[2] : undefined);
    const key = mods.shift ? k.toUpperCase() : k;
    return keyPress(key, codeOf(k), typing ? key : undefined);
  });
  await feed([
    ...(held ? [{ type: "modifiers", ...mods }] : []),
    ...presses,
    ...(held ? [{ type: "modifiers" }] : []),
  ]);
}

/** Type text, key by key, through the compositor to what has the keys. */
export async function type(text: string): Promise<void> {
  await feed([...text].flatMap((ch) => keyPress(ch, codeOf(ch), ch)));
}

/** The wheel over `p`: `dx`, `dy` CSS pixels, as the page's wheel events read them. */
export async function wheel(p: Point, dx: number, dy: number): Promise<void> {
  // Through the compositor, which hands it to what is under `p`: a window's own page or the canvas.
  await feed([toward(p), { type: "wheel", dx, dy, unit: "pixel" }]);
}

/** Eris's figure, top centre: drawn above the windows, as the bars are along the edges. */
export const ERIS: Rect = { x: 560, y: 30, w: 160, h: 160 };

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const within = (outer: Rect, r: Rect) =>
  r.x >= outer.x &&
  r.y >= outer.y &&
  r.x + r.w <= outer.x + outer.w &&
  r.y + r.h <= outer.y + outer.h;

/**
 * A 40 px square of the screen to look at, 130 px clear of its edges (the bars) and of Eris: inside
 * `part` (or outside it, with `out`), on none of `avoid` (the dragged window, where it was).
 */
export function spot(
  part: Rect,
  avoid: Rect[],
  screen: { w: number; h: number },
  out = false,
): Rect {
  for (let y = 130; y + 40 <= screen.h - 130; y += 20) {
    for (let x = 130; x + 40 <= screen.w - 130; x += 20) {
      const r = { x, y, w: 40, h: 40 };
      const placed = out ? !overlaps(part, r) : within(part, r);
      if (placed && !overlaps(ERIS, r) && !avoid.some((a) => overlaps(a, r))) return r;
    }
  }
  throw new Error(`no quiet spot ${out ? "outside" : "inside"} ${JSON.stringify(part)}`);
}

/** A point of the empty canvas: in no window, clear of the bars and of Eris. */
export function emptyAt(desk: Desk): Point {
  const r = spot({ x: 0, y: 0, ...desk.screen }, onScreen(desk).map(rectOf), desk.screen);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}
