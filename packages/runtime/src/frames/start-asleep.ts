/**
 * Which apps start asleep (#590, ADR 0070): mounted with the commands, keys and palette entries
 * their manifest declares, but no surface until their first use (a command, a request, a launch).
 * A start opens what was open before (ADR 0456): every enabled app whose surface is a window the
 * saved session does not show starts asleep, so a first start opens no app window. A window is a
 * centre or floating surface; on a desk whose window host holds the side surfaces too (the shell's:
 * only overlays and the bottom bar stay the runtime's), a left or right one is a window as well.
 * Edge bars, overlays and the apps `desk.roles` names are parts of the desk: they mount. With
 * nothing to go by (safe mode) every app mounts.
 */
import type { AppInfo } from "@endue-ai/bridge";
import { hasSurface } from "../apps-launch";
import { windowPlacement } from "../display";
import { appOf } from "../instances";

export interface AsleepOptions {
  /** The desk has a window host: its side surfaces are windows too. */
  windows?: boolean;
  /** The apps that fill a role of the desk's (`desk.roles`, ADR 0104). */
  parts?: ReadonlySet<unknown>;
}

/** The apps of `apps` that start asleep, given the windows the saved session shows. */
export function startsAsleep(
  apps: readonly AppInfo[],
  shown: ReadonlySet<string> | undefined,
  options: AsleepOptions = {},
): Set<string> {
  if (!shown) return new Set();
  const open = new Set([...shown].map(appOf));
  const asleep = apps.filter(
    (p) =>
      p.enabled &&
      hasSurface(p, true) &&
      windowPlacement(p.manifest?.surfaces?.[0]?.placement, options.windows) &&
      !options.parts?.has(p.id) &&
      !open.has(p.id),
  );
  return new Set(asleep.map((p) => p.id));
}
