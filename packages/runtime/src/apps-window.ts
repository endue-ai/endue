/** What a window of an app opens as (`AppHost`), read from its manifest. */
import type { AppInfo } from "@endue-ai/bridge";
import type { AppHostOptions } from "./app-host-deps";
import { surfaceUrl } from "./app-origins";
import { windowTitle } from "./app-title-messages";
import { instanceNumber } from "./instances";
import type { SurfaceSpec } from "./surfaces";

/** Window `key` of an app at its revision; `hidden` until it is shown. */
export function windowSpec(
  options: AppHostOptions,
  info: AppInfo,
  key: string,
  hidden: boolean,
): SurfaceSpec {
  const { manifest, builtIn } = info;
  const surface = manifest?.surfaces?.[0];
  return {
    id: key,
    title: windowTitle(info),
    src: surfaceUrl(options, info, instanceNumber(key)),
    ...(surface ? { surface: surface.id, placement: surface.placement } : {}),
    ...(hidden || surface?.hidden ? { hidden: true } : {}),
    ...(surface?.window ? { window: surface.window } : {}),
    ...(manifest?.permissions?.some((p) => p.permission === "perm:manage") && builtIn
      ? { asks: true }
      : {}),
  };
}
