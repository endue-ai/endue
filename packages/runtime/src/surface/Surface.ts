/**
 * Surfaces: windows on the desk, as the page lays them out for what it draws of them (the title
 * bar's icon and tools, the shell's own views, the strip of its tabs) and for the app surfaces'
 * places (ADR 0160); the compositor draws their chrome (ADR 0151). The title bar holds three tools
 * and the window's marks (`title-bar.ts`, ADR 0255). The title bar and the grips tell the window
 * manager what a press starts (`host-gestures.ts`): it moves and resizes the window (ADR 0153).
 */

import { mountArrange } from "../arrange";
import { mountWindowTag } from "../eris/window-tag";
import { listenForShortcuts } from "../input";
import type { SurfacePlacement } from "../modes/types";
import { windowsOf } from "../shell/actions";
import type { ShellCtx } from "../shell/context";
import { h, listen, render } from "../shell/dom";
import { icon } from "../shell/icons";
import { focusTab, isFollowing } from "../shell/windows";
import type { Rect } from "../wm/types";
import { surfaceAnchors } from "./anchors";
import { trackTopChrome } from "./clearance";
import { isFloating } from "./coordinates";
import { hostGestures } from "./host-gestures";
import { placeSection } from "./section-place";
import { mountTabs, type TabsView } from "./TabsView";
import { mountTitleBar } from "./title-bar";
import { tabsOf } from "./tree";
import { activeView, resolveView, viewOf } from "./views";
import type { WindowPages } from "./window-pages";

interface Entry {
  el: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
  /** The placement as last drawn; the handlers read it, so a pin needs no rebuild. */
  placement: SurfacePlacement;
  /** Rebuild the whole surface when this changes (language). */
  key: string;
  /** Its tabs: the one shown, under their strip (ADR 0270). */
  tabs: TabsView;
  /** Whether it lies in its own page (ADR 0201), and where its window is on the desk. */
  own: boolean;
  at: Rect;
  /** Refresh the key hints in the tools' labels (the keymap changed), the marks and Pop out. */
  relabel: () => void;
  off: () => void;
}

/**
 * Lay the windows out in `root`; with `ownPages` each window's section lies in a page of its own
 * (ADR 0201), at its top left, and in the page's own layer only where none opens.
 */
export function mountSurfaces(
  root: HTMLElement,
  ctx: ShellCtx,
  ownPages?: (layer: HTMLElement) => WindowPages,
): () => void {
  const layer = h("div", { class: "surfaces" });
  root.append(layer);
  const pages = ownPages?.(layer);
  // An app's section stays in this page while its window lies in a page of its own (ADR 0201):
  // its place never paints, and its focus is this page's, which the keys' routing, Ctrl+Tab and Tab
  // across apps follow as before; only what the window draws moves (`anchors.ts`).
  const anchors = pages ? surfaceAnchors(layer) : undefined;
  // A window's own page hears the desk's keys as the page does: the same keymap decides them.
  const offPageKeys = pages?.watch((_, win) => listenForShortcuts(win, ctx.runtime.shortcuts));
  // What reads a window's DOM elsewhere on the desk finds it in its page (`window-docs.ts`).
  const offDocs = pages && ctx.pages?.attach(pages);
  const live = new Map<string, Entry>();

  /**
   * Title bar text for the tab shown: icon, name, the view's own line and Eris's badge; built
   * again only when one of them changed, so a move, whose every step draws again, paints nothing.
   */
  const drawTitle = (entry: Entry, p: SurfacePlacement) => {
    const view = viewOf(ctx, activeView(ctx, p));
    const shows = JSON.stringify([
      view.icon,
      view.title,
      view.sub,
      view.byEris,
      ctx.tr("madeByEris"),
    ]);
    if (entry.title.dataset.shows === shows) return;
    entry.title.dataset.shows = shows;
    render(entry.title, () => [
      icon(view.icon, 16),
      h("span", { class: "surface-name" }, view.title),
      view.sub ? h("span", { class: "surface-sub" }, view.sub) : null,
      view.byEris ? h("span", { class: "eris-badge" }, ctx.tr("madeByEris")) : null,
    ]);
    entry.el.setAttribute("aria-label", view.title);
  };

  const build = (placed: SurfacePlacement): Entry => {
    const p = placed;
    // The window menu, Pop out and Close, and the pinned and floating marks (ADR 0255); the rest of
    // what a window's tools did are rows of its menu (`desktops/window-rows.ts`).
    const titleBar = mountTitleBar(ctx, () => entry.placement);
    const bar = titleBar.el;
    const title = titleBar.heading;
    const tabs = mountTabs(ctx, p.id);
    const body = h("div", { class: "surface-body" }, tabs.el);
    const el = h(
      "section",
      {
        class: `surface${p.pinned ? " is-pinned" : ""}`,
        "data-surface": p.id,
        role: "region",
        tabindex: "-1",
      },
      bar,
      body,
    );
    /** Focus follows the pointer or keyboard into the window; a tab of its strip asks for itself. */
    const focusFrom = (target: EventTarget | null) => {
      if ((target as Element | null)?.closest?.("[data-tab]")) return;
      focusTab(ctx, p.id);
    };
    // A host that hears the presses put the window pressed in use before this page heard it (the
    // compositor, ADR 0230): the press asks nothing here, nor does the focus it moves, which may
    // be heard after the person pressed another window. A focus the keys move still asks.
    let pressing = false;
    const press = (down: boolean) => (e: Event) => {
      pressing = down && ctx.wm.decidesPress === true;
      if (down && !pressing) focusFrom(e.target);
    };
    const offs = [
      // What is being done in it, in its title bar (ADR 0760).
      mountWindowTag(ctx, bar, () => p.id),
      listen(el, "pointerdown", press(true)),
      ...["pointerup", "pointercancel"].map((type) => listen(el, type, press(false))),
      // The focus the page moves as it follows a desk it was told asks nothing either.
      listen(el, "focusin", (e) => !pressing && !isFollowing(ctx) && focusFrom(e.target)),
      // A press in its own page is at that page's point: on the desk, the window's place plus it.
      hostGestures(
        el,
        bar,
        () => entry.placement,
        ctx,
        () => (entry.own ? entry.at : undefined),
      ),
    ];
    const entry: Entry = {
      el,
      title,
      body,
      placement: p,
      key: "",
      tabs,
      own: false,
      at: { x: 0, y: 0, w: 0, h: 0 },
      relabel: titleBar.relabel,
      off: () => {
        for (const off of offs) off();
        entry.tabs.off();
      },
    };
    return entry;
  };

  const draw = () => {
    const s = ctx.store.get();
    // Where the window manager drew each window and at what level (#83).
    const shown = new Map(s.wm.front.map((w) => [w.id, w]));
    const surfaces = windowsOf(s);
    const keep = new Set(surfaces.map((p) => p.id));
    for (const [id, entry] of live) {
      if (keep.has(id)) continue;
      entry.off();
      entry.el.remove();
      live.delete(id);
      anchors?.drop(id);
      pages?.close(id);
    }
    surfaces.forEach((p) => {
      // The window manager's gesture holds it (ADR 0153): laid out where it is held, so what the
      // page draws of it follows the pointer; the compositor draws the glides.
      const held = ctx.held.rect(p.id);
      const at = shown.get(p.id);
      const rect = held ?? at?.rect;
      // Only the language rebuilds a window: a rebuild would reload an app's frame inside it.
      const key = JSON.stringify([s.lang]);
      let entry = live.get(p.id);
      if (entry && entry.key !== key) {
        entry.off();
        entry.el.remove();
        entry = undefined;
      }
      if (!entry) {
        entry = build(p);
        entry.key = key;
        live.set(p.id, entry);
        layer.append(entry.el);
      }
      // Its own page once the window manager placed it (ADR 0201).
      const own = !entry.own && rect ? pages?.host(p.id, rect.w, rect.h) : null;
      if (own) {
        // Its apps' places stay in this page, with the focus one of them has, before the
        // window goes to its own: moved there with it, a focused place lost its focus.
        anchors?.hold(p.id, entry.el, entry.body);
        own.append(entry.el);
        entry.own = true;
      }
      entry.placement = p;
      const views = tabsOf(p).map((t) => resolveView(s, p, t.view));
      entry.tabs.update(p);
      entry.el.classList.toggle(
        "is-eris",
        views.every((view) => viewOf(ctx, view).byEris),
      );
      entry.el.classList.toggle("is-pinned", p.pinned);
      entry.el.dataset.floating = String(isFloating(p));
      // A window maximized before fills has a restore but no fill.
      const fill = p.fill ?? (p.restore ? "full" : undefined);
      entry.el.classList.toggle("is-dragging", held !== undefined);
      if (fill) entry.el.dataset.fill = fill;
      else delete entry.el.dataset.fill;
      entry.relabel();
      drawTitle(entry, p);
      if (rect) {
        // Where a press in its own page lies on the desk (`hostGestures`).
        entry.at = rect;
        placeSection(entry.el, rect, entry.own);
      }
      entry.el.style.zIndex = String(at?.z ?? 1);
      entry.el.classList.toggle("is-focused", p.id === s.focused);
      if (entry.own) anchors?.hold(p.id, entry.el, entry.body);
    });
  };
  draw();
  // A window's page that opens later (they open spaced) takes the window over on the next draw. One
  // that goes under a window still shown (the shell replaced it) gives it back to this page, which
  // draws it until the page the next draw opens paints.
  let disposed = false;
  const offPageOpened = pages?.watch((id) => {
    queueMicrotask(draw);
    return () => {
      const entry = live.get(id);
      if (disposed || !entry?.own) return;
      entry.own = false;
      layer.append(entry.el);
      queueMicrotask(draw);
    };
  });
  // A window kept here for a press held in this page takes its page once the press ends.
  const offFreed = pages?.freed(() => queueMicrotask(draw));
  const offs = [
    ...(offPageOpened ? [offPageOpened] : []),
    ...(offFreed ? [offFreed] : []),
    ctx.store.watch(
      (s) => [
        windowsOf(s),
        s.adopted,
        s.focused,
        s.tab,
        s.lang,
        s.desktop,
        s.pan,
        s.agents,
        s.tasks,
        s.drawer,
      ],
      draw,
    ),
    // A new key only changes the tools' hints; rebuilding would remount every view.
    ctx.runtime.keymap.onChange(() => {
      for (const entry of live.values()) entry.relabel();
    }),
    listen(window, "resize", draw),
    ctx.held.onChange(draw),
    trackTopChrome(layer, root.closest(".shell") ?? root),
    // Tile, cascade and spread, with their button in the right rail (ADR 0116, ADR 0220).
    mountArrange(root, ctx),
  ];
  return () => {
    disposed = true;
    for (const off of offs) off();
    for (const entry of live.values()) entry.off();
    offPageKeys?.();
    offDocs?.();
    pages?.dispose();
    layer.remove();
  };
}
