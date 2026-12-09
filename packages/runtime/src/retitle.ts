/**
 * Another title for an app's open window (the desk's language changed, ADR 0458): its section's, its
 * window's and its buffer's, unless the app named that buffer otherwise.
 */
import type { Buffers } from "./buffers";
import type { SurfaceHost } from "./surfaces";
import type { WindowHost } from "./window-host";

export function retitler(
  surfaces: Pick<SurfaceHost, "retitle">,
  buffers: Pick<Buffers, "get" | "update">,
  windows?: Pick<WindowHost, "retitle">,
) {
  return (key: string, title: string, was: string): void => {
    surfaces.retitle(key, title);
    windows?.retitle?.(key, title);
    const buffer = `surface:${key}`;
    if (buffers.get(buffer)?.name === was) buffers.update(buffer, { name: title });
  };
}
