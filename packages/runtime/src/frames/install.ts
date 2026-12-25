/**
 * Hidden surfaces are unloaded and their state kept (ADR 0070), over the runtime's surfaces and
 * app host: which surfaces count (centre and floating ones, the windows), which keep a live frame
 * (the window manager's live budget decides, ADR 0134, ADR 0151, #83: the runtime only carries its
 * set out), asking the app for its state and the placeholder that stands in for the frame. On a
 * desk without a window manager host that decides (the runtime's tests and fixture pages) every
 * window keeps its frame. Every surface's frame is also watched for answers (#39, `watch.ts`); one
 * the person stopped stays unloaded until they reload it. An app's reload waits for what its
 * frame already sent, its last desk:state with it (`reload.ts`). In the app a hidden overlay (the
 * launcher, the palette's app, a permission prompt not asked yet) sleeps too while the desk's page
 * is hidden, its window closed or out of sight, and loads again when the page shows or the overlay
 * does (#312, ADR 0246): nobody can see it, and each is a renderer of its own. One that holds the
 * person's work (`uncover.ts`) stays. One never shown since the desk started sleeps while the page
 * shows too, until it is shown or asked (#932, ADR 0453).
 */

import { appMic } from "../app-mic";
import { LIVE_SURFACES } from "../core/defaults";
import type { DeskContext } from "../policies/context";
import type { Lang } from "../shell/copy";
import type { SurfaceSpec } from "../surfaces";
import { defineFrameCommands } from "./commands";
import { framesText } from "./copy";
import { placeholder } from "./placeholder";
import { type FrameCounts, FramePolicy, type FrameTimers, realTimers } from "./policy";
import { frameReloads } from "./reload";
import { askState, SURFACE_STATE } from "./state";
import { type FrameResponses, watchFrames } from "./watch";

export { LIVE_SURFACES };
/**
 * How long a frame loading again for an app that still sleeps (no hello yet) is not put back to
 * sleep: what waits for its hello, and the state it is to be handed, would go with it.
 */
export const LOADING_MS = 10_000;
/**
 * The overlays live from the start: Mod+K opens the palette, whose first press would load it first,
 * and a permission question comes while the person waits on what they did (ADR 0453).
 */
const AT_ONCE: ReadonlySet<string> = new Set(["desk.palette", "endue.permissions"]);

/** What a window host tells the runtime about the surfaces it holds (the shell's windows). */
export interface WindowVisibility {
  /**
   * The windows that keep a live frame, as the window manager's live budget decided; undefined
   * until it has, or on a desk whose host decides none: then every window keeps its frame.
   */
  live?(): ReadonlySet<string> | undefined;
  /** Hear changes that may let a frame in or leave it out; returns a function that stops. */
  onChange?(listener: () => void): () => void;
}

/** What unloading needs from the app host. */
export interface FrameHost {
  greeted(id: string): boolean;
  busy(id: string, except?: string): boolean;
  request(id: string, name: string, args?: unknown): Promise<unknown>;
  unloaded(id: string, state: unknown): void;
  /** Whether the app has no live frame until its next hello: unloaded, or loading again. */
  asleep?(id: string): boolean;
  /** The keys went to window `id`: it is its app's window in use (ADR 0212). */
  focused?(id: string): void;
}

export interface FramesDeps {
  windows?: WindowVisibility;
  host(): FrameHost | undefined;
  timers?: FrameTimers;
  /** The language of the Not responding window and its commands (#39); Korean by default. */
  lang?: Lang;
}

export interface Frames {
  /** Content surfaces and hosted side windows may be unloaded when out of sight. */
  opened(spec: SurfaceSpec, windowed?: boolean): void;
  closed(id: string): void;
  /** Something that may show or hide surfaces happened: look again once it has settled. */
  changed(): void;
  /** The keys went to surface `id` (null: to none): it is the most recent now, and may wake. */
  focused(id: string | null): void;
  /** Load an unloaded frame again (the app host's `wake`); true when its frame is live after. */
  wake(id: string): boolean;
  /** Load `src` in an app's frame (a hot reload) once what the frame already sent has arrived. */
  reload(id: string, src: string): void;
  /** The windows' frames loaded in sight and out of it and asleep, and the budget in force. */
  counts(): FrameCounts & { budget: number };
  /** Whether each frame answers the desk, with Wait, Stop and Reload (#39). */
  readonly responses: FrameResponses;
  dispose(): void;
}

export function installFrames(
  ctx: Pick<DeskContext, "surfaces" | "hub" | "win" | "shortcuts" | "bridge" | "language">,
  deps: FramesDeps,
): Frames {
  const { surfaces, win, shortcuts } = ctx;
  const { settings } = ctx.hub;
  const { windows } = deps;
  // An app's captures end with its page: a window closed, a frame reloaded (by the runtime or by
  // the shell, `loadedAgain`), unloaded or stopped.
  const mic = ctx.bridge ? appMic(ctx.bridge) : undefined;
  const timers = deps.timers ?? realTimers;
  /** The desk's language when the words are needed, not when the frames were installed (issue 1680). */
  const language = (): Lang => ctx.language?.() ?? deps.lang ?? "ko";
  const specs = new Map<string, SurfaceSpec>();
  /** When each frame loaded again, for LOADING_MS. */
  const loaded = new Map<string, number>();
  /** The surfaces the unload policy counts: the windows. */
  const windowed = new Set<string>();
  /** And the overlays, in the app only: one hidden sleeps while the desk is out of sight. */
  const overlays = new Set<string>();
  const doc = win.document;
  /** The overlays shown since the desk started. */
  const shown = new Set<string>();
  const overlayKept = (id: string) => {
    if (surfaces.visible(id)) shown.add(id);
    const sought = shown.has(id) || AT_ONCE.has(id);
    return (sought && !doc.hidden) || surfaces.visible(id) || surfaces.kept(id);
  };
  /** desk.surfaces.live, for the inspector: the window manager's budget reads it. */
  const budget = () => {
    const value = settings.get<unknown>(LIVE_SURFACES, 8);
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 8;
  };
  const unload = async (id: string, still: () => boolean) => {
    const host = deps.host();
    // Loading again for what waits on it (a request, a command): it sleeps again once it answered.
    const since = loaded.get(id);
    if (since !== undefined && timers.now() - since < LOADING_MS && host?.asleep?.(id))
      return false;
    const spec = specs.get(id);
    const params = { surface: spec?.surface ?? "main" };
    const ask = (p: typeof params) => host?.request(id, SURFACE_STATE, p) ?? Promise.resolve();
    const kept = host?.greeted(id) ? await askState(ask, params, timers) : undefined;
    // Shown again meanwhile, or the desk waits on another answer from it: keep it for now.
    if (!still() || host?.busy(id, SURFACE_STATE)) return false;
    const doc = surfaces.get(id)?.ownerDocument;
    // Pressed, it loads with the focus: the surface takes it first, so the frame gets it.
    const use = () => {
      surfaces.get(id)?.focus();
      frames.wake(id);
    };
    const line = framesText(language(), "unloadedLine");
    const text = { title: spec?.title ?? id, line, reload: framesText(language(), "reload") };
    const stand = doc && placeholder(doc, text, use);
    if (!stand || !surfaces.unload(id, stand)) return false;
    mic?.gone(id);
    host?.unloaded(id, kept);
    return true;
  };
  /** The looks due when a frame's grace after loading again ends. */
  const graces: (() => void)[] = [];
  /** A frame loading again for what waits on it stays while the host hears that it woke. */
  const loading = (id: string) => {
    const since = loaded.get(id);
    return since !== undefined && timers.now() - since < LOADING_MS;
  };
  const policy = new FramePolicy({
    // The window manager's set; with none decided, every window keeps its frame.
    live: (id) => {
      if (overlays.has(id)) return overlayKept(id) || loading(id);
      const live = windows?.live?.();
      return live ? live.has(id) || loading(id) : true;
    },
    // The surface the keys go to is never unloaded.
    focused: () => shortcuts.focused,
    unload,
    remount: (id) => {
      loaded.set(id, timers.now());
      surfaces.remount(id);
      // Look again once the grace ends: the set may have left the frame out.
      graces.push(timers.after(LOADING_MS, () => changed()));
    },
    timers,
  });
  // Changes come in bursts (a window drawn, then focused): one look once they have settled.
  let queued = false;
  const changed = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      policy.check();
    });
  };
  const offs = [surfaces.onChange(changed), windows?.onChange?.(changed)];
  if (windows) {
    doc.addEventListener("visibilitychange", changed);
    offs.push(() => doc.removeEventListener("visibilitychange", changed));
  }
  const watch = watchFrames(ctx, {
    host: deps.host,
    timers,
    lang: language,
    title: (id) => specs.get(id)?.title ?? id,
    // A stopped frame is the person's to load again: the policy neither counts nor loads it.
    stopped: (id) => {
      mic?.gone(id);
      policy.untrack(id);
    },
    reloaded: (id) => {
      if (windowed.has(id) || overlays.has(id)) policy.track(id);
      changed();
    },
  });
  const responses: FrameResponses = {
    ...watch.responses,
    // Unloaded and not stopped: the live budget put it to sleep (desk.windows.list says so, #82).
    asleep: (id) => surfaces.unloaded(id) && watch.responses.state(id) !== "stopped",
    // A stopped frame loads again; a sleeping one wakes now, as a press on it does (#54).
    reload: (id) => watch.responses.reload(id) || (responses.asleep(id) && frames.wake(id)),
    // The shell loaded the page again by itself (#378): nothing of the old one is left to stop.
    loadedAgain: (id) => mic?.gone(id),
  };
  offs.push(defineFrameCommands(ctx.hub.commands, responses, language));
  const reloads = frameReloads({
    win,
    timers,
    // A frame that said hello and is on the page may still have a desk:state on its way.
    live: (id) => {
      const host = deps.host();
      return host?.greeted(id) && !host.asleep?.(id) ? surfaces.frame(id) : null;
    },
    load: (id, src) => surfaces.reload(id, src),
  });
  const frames: Frames = {
    opened(spec, inWindow) {
      specs.set(spec.id, spec);
      watch.track(spec.id);
      if (windows && spec.placement === "overlay") {
        overlays.add(spec.id);
        policy.track(spec.id);
        changed();
        return;
      }
      if (!inWindow && spec.placement !== "center" && spec.placement !== "floating") return;
      windowed.add(spec.id);
      policy.track(spec.id);
      changed();
    },
    closed(id) {
      mic?.gone(id);
      specs.delete(id);
      loaded.delete(id);
      windowed.delete(id);
      overlays.delete(id);
      shown.delete(id);
      reloads.forget(id);
      watch.untrack(id);
      policy.untrack(id);
      changed();
    },
    changed,
    focused(id) {
      if (id) deps.host()?.focused?.(id);
      changed();
    },
    // A stopped frame loads only from its Reload: what waits on it waits for that.
    wake: (id) => watch.responses.state(id) !== "stopped" && policy.wake(id),
    reload: (id, src) => {
      mic?.gone(id);
      reloads.reload(id, src);
    },
    counts: () => ({ ...policy.counts(), budget: Math.floor(budget()) }),
    responses,
    dispose() {
      for (const off of offs) off?.();
      for (const cancel of graces) cancel();
      mic?.dispose();
      reloads.dispose();
      watch.dispose();
      policy.dispose();
    },
  };
  return frames;
}
