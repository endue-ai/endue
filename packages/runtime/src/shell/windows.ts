/**
 * Surfaces as windows: ⌘N opens a new window of the focused app, a app's window takes further
 * windows of that app as tabs (ADR 0270), and a tab closes or takes another view. Each is an edit the window manager makes (crates/desk-wm, #83),
 * as are maximizing, snapping and moving or resizing by a step (`window-commands.ts`, ADR 0153).
 * What stays the runtime's: the app surface in use takes the keys once the desk that made it is
 * in, and closing a window unmounts the apps it showed for the session (ADR 0040), once the
 * person said what becomes of their unsaved changes (desk.buffers).
 */
import { appOf } from "../instances";
import { heldElsewhere, outWindows, windowApps } from "../surface/placed";
import { shownTab, tabKind, tabsOf } from "../surface/tree";
import { resolveView } from "../surface/views";
import type { Edit, Published } from "../wm/types";
import { takeDesk } from "../wm/view";
import { type Ctx, edit, settled, windowsOf } from "./actions";
import { endAway, ownWindow, putAwayRunning, running } from "./close-running";

/**
 * The runtime's surfaces follow the tab in use: an app's takes the keys, a view of the shell's
 * own takes them from the apps. Only after a focus the person or a command asked for.
 */
function follow(ctx: Ctx): void {
  const s = ctx.store.get();
  if (s.focused === null) return;
  const app = s.wm.focusedApp;
  // Following asks for nothing (ADR 0230): the window manager has this tab in use already, and
  // asking for its window again could take the window in use back from a later press.
  if (app) {
    if (ctx.runtime.shortcuts.focused !== app) ctx.runtime.followSurface(app);
  } else if (ctx.runtime.shortcuts.focused) {
    ctx.runtime.followSurface(null);
  }
}

/** The desks (by their store) taking what the window manager published now. */
const taking = new WeakSet<object>();

/**
 * Whether the desk is taking a desk the window manager published: a focus the page moves
 * meanwhile is the page following, never the person asking for a window.
 */
export const isFollowing = (ctx: Pick<Ctx, "store">): boolean => taking.has(ctx.store);

/**
 * Take a desk the window manager published; when it put another window or tab in use (a press
 * it heard, a close, an agent's call), the page's focus goes along (ADR 0230). The page asks for
 * nothing here. While a move the runtime asked for is on its way, its own desk is the one to
 * follow (`focusing`): one that answers an earlier move names a focus already given away.
 */
export function takeAndFollow(ctx: Ctx, published: Published): void {
  const was = ctx.store.get();
  taking.add(ctx.store);
  try {
    takeDesk(ctx.store, published);
    const s = ctx.store.get();
    const same =
      s.focused === was.focused && s.tab === was.tab && s.wm.focusedApp === was.wm.focusedApp;
    if (same || s.focused === null || movesOf(ctx).going > 0) return;
    ctx.runtime?.followSurface(s.wm.focusedApp, true);
  } finally {
    taking.delete(ctx.store);
  }
}

/** Each desk's focus moves (by its store): how many were asked, and how many are on their way. */
const moves = new WeakMap<object, { asked: number; going: number }>();

function movesOf(ctx: Ctx): { asked: number; going: number } {
  const known = moves.get(ctx.store);
  if (known) return known;
  const m = { asked: 0, going: 0 };
  moves.set(ctx.store, m);
  return m;
}

/**
 * `edits` that move the focus, then the runtime's surfaces follow it: only when no later move was
 * asked and the runtime's focus is where this one left it. In the app the desk comes back late
 * (ADR 0153), so a desk that answers an earlier move names a focus already given away; following
 * it took the focus back, which asked again, and two moves on their way never settled (issue 160).
 * It follows on the desk the batches asked for after it leave: a press that focuses a window and
 * puts it in the drawer with the same click follows no window that is gone, since focusing an
 * app's surface shows its window (issue 159, finding 12).
 */
async function focusing(ctx: Ctx, ...edits: Edit[]): Promise<unknown[]> {
  const m = movesOf(ctx);
  const mine = ++m.asked;
  const keys = ctx.runtime.shortcuts.focused;
  m.going += 1;
  try {
    const answers = await edit(ctx, ...edits);
    await settled(ctx);
    if (m.asked === mine && ctx.runtime.shortcuts.focused === keys) follow(ctx);
    return answers;
  } finally {
    m.going -= 1;
  }
}

/** The apps a close answered: they unmount for the session (ADR 0040). */
function unmount(ctx: Ctx, answer: unknown): void {
  if (!Array.isArray(answer)) return;
  for (const app of answer) {
    if (typeof app === "string") ctx.runtime.apps?.unmount(app);
  }
}

/** Reveal an app's tab, wherever it is (another desktop, the drawer), else in a new window. */
export function showApp(ctx: Ctx, id: string): Promise<unknown[]> {
  return focusing(ctx, { op: "show-app", id });
}

/**
 * Focus a surface, showing one of its tabs (the one it shows when none is named). One already in
 * use is not asked for again, unless a move is on its way: the desk that names it in use is not
 * the last.
 */
export function focusTab(ctx: Ctx, surface: string, tab?: string): Promise<unknown[]> {
  const s = ctx.store.get();
  const inUse = s.focused === surface && (tab === undefined || s.tab === tab);
  if (inUse && movesOf(ctx).going === 0) {
    follow(ctx);
    return Promise.resolve([null]);
  }
  return focusing(ctx, { op: "focus", window: surface, ...(tab ? { tab } : {}) });
}

/** Switch a window between normal and floating, keeping where it is on screen. */
export function toggleFloating(ctx: Ctx, id: string): Promise<unknown[]> {
  return edit(ctx, { op: "toggle-floating", id });
}

/** The focused window, for the palette's window commands; nothing happens with none. */
export function focusedWindow(ctx: Ctx): string | undefined {
  const s = ctx.store.get();
  return windowsOf(s).find((p) => p.id === s.focused)?.id;
}

/**
 * A new surface with one launcher tab, cascading from the middle of what is in sight: its id, the
 * first `window-<n>` no window on any desktop or in the drawer has (issue 101).
 */
export async function newWindow(ctx: Ctx): Promise<string> {
  const [id] = await focusing(ctx, { op: "new-window" });
  return typeof id === "string" ? id : "";
}

/** Open a separate instance of the app in use. A launcher is the fallback for shell views. */
export async function newFocusedWindow(ctx: Ctx): Promise<string> {
  const s = ctx.store.get();
  const out = outWindows(s).find((p) => p.id === s.focused);
  // A browser iframe forwards its shortcut directly, without a compositor press to focus it.
  const keyed = ctx.runtime.shortcuts.focused;
  const fromFrame = !ctx.wm.decidesPress && s.adopted.some((a) => a.id === keyed);
  const instance = fromFrame ? keyed : (s.wm.focusedApp ?? (out && windowApps(s, out.id)[0]));
  const another = ctx.runtime.apps?.another;
  if (!instance || !another) return newWindow(ctx);
  const key = another(appOf(instance));
  await showApp(ctx, key);
  return key;
}

/** Move the existing tab to a new window. Used by the browser host, which has no native pointer. */
export function detachTab(
  ctx: Ctx,
  window: string,
  tab: string,
  at: { x: number; y: number },
): Promise<unknown[]> {
  return focusing(ctx, { op: "detach-tab", window, tab, at });
}

/** The app whose windows window `id` takes as tabs; none for a window of the shell's own view. */
export function tabKindOf(ctx: Pick<Ctx, "store">, id: string): string | undefined {
  const s = ctx.store.get();
  const p = windowsOf(s).find((w) => w.id === id);
  return p && tabKind(tabsOf(p), (view) => resolveView(s, p, view));
}

/**
 * A new tab in a window (the focused one unless named): another window of the app it shows
 * (ADR 0212), the only kind of tab a window takes (ADR 0270). The window manager is told of the
 * tab before the app's window opens, so that one never has a window of its own. Answers the
 * tab's id; nothing for a window that takes no tab.
 */
export async function newTab(ctx: Ctx, surface?: string): Promise<string | undefined> {
  const window = surface ?? focusedWindow(ctx);
  const app = window === undefined ? undefined : tabKindOf(ctx, window);
  const another = ctx.runtime.apps?.another;
  if (window === undefined || app === undefined || !another) return undefined;
  let asked: Promise<unknown[]> | undefined;
  const ask = (opening: string) => {
    asked = focusing(ctx, { op: "add-tab", window, view: `app:${opening}` });
  };
  const held = heldElsewhere(ctx.store.get(), window);
  const key = another(app, ask, (opening) => held.has(opening));
  const [tab] = (await asked) ?? [];
  if (typeof tab === "string") return tab;
  // The window did not take it: no window of the app stays open for a tab that is not there.
  ctx.runtime.apps?.unmount(key);
  return undefined;
}

/** The focused window shows the tab `step` places on (1 next, -1 previous), wrapping around. */
export function stepTab(ctx: Ctx, step: number): Promise<unknown[]> {
  return focusing(ctx, { op: "step-tab", step });
}

/**
 * The focused window shows its `n`th tab, counted from 1, or its last for `n` below 1 (⌘1…⌘8 and
 * ⌘9, ADR 0777). Nothing happens past its last tab, or with no window in use.
 */
export async function showTabAt(ctx: Ctx, n: number): Promise<void> {
  const s = ctx.store.get();
  const window = windowsOf(s).find((p) => p.id === s.focused);
  if (!window) return;
  const tabs = tabsOf(window);
  const tab = n < 1 ? tabs.at(-1) : tabs[n - 1];
  if (tab) await focusTab(ctx, window.id, tab.id);
}

/**
 * Close the window in use with every tab it holds (⇧⌘W, ADR 0777): on the desktop in front, or out
 * in an OS window of its own. Unsaved changes are asked about first, as for any close.
 */
export async function closeWindowInUse(ctx: Ctx): Promise<void> {
  const s = ctx.store.get();
  const window = [...windowsOf(s), ...outWindows(s)].find((p) => p.id === s.focused);
  if (window) await closeWindow(ctx, window.id);
}

/** Whether window `id` may close: its apps' buffers with unsaved changes asked about first. */
function mayClose(ctx: Ctx, id: string): Promise<boolean> {
  const apps = windowApps(ctx.store.get(), id);
  return ctx.runtime.buffers.mayGo("close", { apps });
}

/**
 * Close a window: the apps it shows unmount for the session (ADR 0040). Unsaved changes in them
 * are asked about first, as `Mod+W` asks; the window stays when the person keeps one. A window
 * with a terminal that runs a program is not asked about and not closed: it goes into the drawer
 * with the program running (`close-running.ts`, ADR 1005).
 */
export async function closeWindow(ctx: Ctx, id: string): Promise<void> {
  if (await putAwayRunning(ctx, id)) return;
  if (!(await mayClose(ctx, id))) return;
  const [apps] = await edit(ctx, { op: "close-window", id });
  unmount(ctx, apps);
}

/**
 * End window `id` put away in the drawer with its programs (the notice's End, ADR 1005): whether
 * it closed. What could be saved in it is asked about first.
 */
export function endAwayWindow(ctx: Ctx, id: string): Promise<boolean> {
  return endAway(ctx, id, (apps) => unmount(ctx, apps));
}

/**
 * Close a tab (the one the focused window shows unless named): the app's window it showed
 * unmounts, once the person said what becomes of its unsaved changes. A window's last tab closes
 * the window.
 */
export async function closeTab(ctx: Ctx, surface?: string, tab?: string): Promise<void> {
  const s = ctx.store.get();
  const window = windowsOf(s).find((p) => p.id === (surface ?? s.focused));
  if (window) {
    const tabs = tabsOf(window);
    const closing = tabs.find((t) => t.id === (tab ?? shownTab(window).id));
    if (!closing) return;
    const view = resolveView(s, window, closing.view);
    const apps = view.startsWith("app:") ? [view.slice("app:".length)] : [];
    // A window's last tab is the window: one with a program running goes into the drawer. A tab
    // beside others goes there as a window of its own, and the others stay (ADR 1005).
    if (tabs.length === 1 && (await putAwayRunning(ctx, window.id))) return;
    if (tabs.length > 1 && running(ctx, apps).length > 0) {
      const own = await ownWindow(ctx, window.id, closing.id);
      if (own) return closeWindow(ctx, own);
    }
    const may =
      tabs.length === 1 ? mayClose(ctx, window.id) : ctx.runtime.buffers.mayGo("close", { apps });
    if (!(await may)) return;
  }
  const [apps] = await focusing(ctx, {
    op: "close-tab",
    ...(surface ? { window: surface } : {}),
    ...(tab ? { tab } : {}),
  });
  unmount(ctx, apps);
}

export function showInTab(
  ctx: Ctx,
  surface: string,
  tab: string,
  view: string,
): Promise<unknown[]> {
  return focusing(ctx, { op: "show-in-tab", window: surface, tab, view });
}

/**
 * Bring a view up: into the focused launcher tab if there is one, else focus a tab that already
 * shows it, else open it as its own surface. Several come up together, the last in front.
 */
export function openView(ctx: Ctx, ...views: string[]): Promise<unknown[]> {
  return focusing(ctx, ...views.map((view): Edit => ({ op: "open-view", view })));
}
