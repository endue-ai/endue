/**
 * Views a host draws itself, beside the compositor's surfaces: the shell's panes. Focus cycling
 * (desk.display) goes through them first, and each is a buffer (desk.buffers), so switching,
 * cycling and closing buffers reach them as they reach app surfaces.
 */
import type { BuffersPolicy } from "./policies/buffers";

export interface HostViews {
  /** View ids in reading order. */
  ids(): string[];
  focused(): string | null;
  /**
   * The app surface the host's window in use shows, when that pane is an app's: its buffer is
   * the one in use, whichever way the focus came, so Mod+W closes what shows as focused (#163).
   */
  inUse?(): string | null;
  focus(id: string): void | Promise<unknown>;
  /** What a view shows, as the buffer list names it. */
  title(id: string): string;
  /** Close a view: desk.buffers.close on its buffer. */
  close(id: string): void;
  /** Hear when views open, close, change what they show or take the focus. */
  onChange(listener: () => void): () => void;
}

export interface ViewRouting {
  owns(id: string): boolean;
  dispose(): void;
}

/** Keep the buffer list in step with the host's views. */
export function connectViews(views: HostViews | undefined, buffers: BuffersPolicy): ViewRouting {
  if (!views) return { owns: () => false, dispose: () => {} };
  let known = new Set<string>();
  let focused: string | null = null;
  let using: string | null = null;
  const sync = () => {
    const ids = views.ids();
    for (const id of known) if (!ids.includes(id)) buffers.surfaceClosed(id);
    for (const id of ids) {
      if (known.has(id)) buffers.buffers.update(`surface:${id}`, { name: views.title(id) });
      else buffers.surfaceOpened(id, views.title(id));
    }
    known = new Set(ids);
    const now = views.focused();
    if (now !== focused) buffers.focused(now);
    focused = now;
    const app = views.inUse?.() ?? null;
    if (app !== using) buffers.focused(app);
    using = app;
  };
  sync();
  return { owns: (id) => known.has(id), dispose: views.onChange(sync) };
}
