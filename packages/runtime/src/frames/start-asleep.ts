/**
 * Which apps start asleep (#590, ADR 0070): mounted with the commands, keys and palette entries
 * their manifest declares, but no surface until their first use (a command, a request, a launch).
 * A start opens what was open before (ADR 0456): every enabled app whose surface is a window the
 * saved session does not show starts asleep, so a first start opens no app window. A window is a
 * centre or floating surface; on a desk whose window host holds the side surfaces too (the shell's:
 * only overlays and the bottom bar stay the runtime's), a left or right one is a window as well.
 * Edge bars, overlays and the apps `desk.roles` names are parts of the desk: they mount. With
 * nothing to go by (safe mode) every app mounts. An app's later windows (ADR 0212) start the same
 * way: open when the session shows them, asleep when it has them in the drawer.
 */
import type { AppInfo } from "@endue-ai/bridge";
import { hasSurface } from "../apps-launch";
import { windowPlacement } from "../display";
import { appOf, instanceKey, instanceNumber } from "../instances";

export interface AsleepOptions {
  /** The desk has a window host: its side surfaces are windows too. */
  windows?: boolean;
  /** The apps that fill a role of the desk's (`desk.roles`, ADR 0104). */
  parts?: ReadonlySet<unknown>;
}

/** What opens at a start, by window key. */
export interface StartWindows {
  /** Those that start asleep. */
  asleep: ReadonlySet<string>;
  /** The windows of each app that starts with others than its first alone. */
  windows: ReadonlyMap<string, readonly string[]>;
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
    (p) => windowed(p, options) && !options.parts?.has(p.id) && !open.has(p.id),
  );
  return new Set(asleep.map((p) => p.id));
}

const windowed = (p: AppInfo, options: AsleepOptions) =>
  p.enabled &&
  hasSurface(p, true) &&
  windowPlacement(p.manifest?.surfaces?.[0]?.placement, options.windows);

/** Whether a key read from the store is one a window has: no `@1`, no `@02`. */
const isKey = (key: string) => instanceKey(appOf(key), instanceNumber(key)) === key;

/** What opens at a start, given the windows the saved session shows and those it has put `away`. */
export function startWindows(
  apps: readonly AppInfo[],
  shown: ReadonlySet<string> | undefined,
  away: ReadonlySet<string>,
  options: AsleepOptions = {},
): StartWindows {
  const asleep = startsAsleep(apps, shown, options);
  const windows = new Map<string, string[]>();
  if (!shown) return { asleep, windows };
  for (const app of apps.filter((p) => windowed(p, options))) {
    const kept = [...shown, ...away].filter((key) => appOf(key) === app.id && isKey(key));
    if (kept.every((key) => key === app.id)) continue;
    const part = options.parts?.has(app.id) === true;
    // The first stays closed when the app was open in others alone.
    if (part || !kept.some((key) => shown.has(key))) kept.push(app.id);
    const keys = [...new Set(kept)].sort((a, b) => instanceNumber(a) - instanceNumber(b));
    windows.set(app.id, keys);
    for (const key of keys) if (!shown.has(key) && !(part && key === app.id)) asleep.add(key);
  }
  return { asleep, windows };
}
