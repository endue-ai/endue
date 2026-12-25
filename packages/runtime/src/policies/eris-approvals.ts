/**
 * Eris's settings the core acts on, written to it as its own once the settings are in and after
 * each change. desk.eris.approvals (ADR 0464): how often her irreversible calls wait for the person,
 * the core's `eris.approvals`. desk.eris.check (ADR 0671): her check before she says a task is
 * done, the core's `eris.check`, which leaves the check out of her turns while it is off.
 * desk.eris.seen and desk.eris.seen-skip (ADR 0852): whether the desk keeps what is on screen, the
 * core's `eris.seen` and `eris.seen-skip`. desk.eris.work-rules, -steps, -minutes and -tokens (ADR
 * 0888, ADR 0893): what her command lines may do in a folder and how long a request may go on there,
 * the core's `eris.work-*`. Agents cannot change the approvals nor these (settings-commands.ts).
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { ERIS_APPROVALS } from "../core/defaults";
import { CHECK_SETTING } from "../eris/check";
import { CORE_SEEN, CORE_SEEN_SKIP, SEEN_SETTING, SEEN_SKIP } from "../seen/settings";
import type { Settings } from "../settings";
import { CORE_WORK } from "../work/settings";
import { mirrorSetting } from "./language";

/** The setting in the core, which reads no value as `important`. */
export const CORE_ERIS_APPROVALS = "eris.approvals";
/** The setting in the core, which reads no value as on. */
export const CORE_ERIS_CHECK = "eris.check";

export function mirrorEris(
  settings: Pick<Settings, "get" | "onChange">,
  bridge: Pick<BridgeClient, "call">,
): { synced: Promise<void>; stop(): void } {
  const mirrors = [
    mirrorSetting(settings, bridge, ERIS_APPROVALS, CORE_ERIS_APPROVALS, "important"),
    mirrorSetting(settings, bridge, CHECK_SETTING, CORE_ERIS_CHECK, true),
    // What was on screen (ADR 0852): the core reads the screen only while this is true.
    mirrorSetting(settings, bridge, SEEN_SETTING, CORE_SEEN, false),
    mirrorSetting(settings, bridge, SEEN_SKIP, CORE_SEEN_SKIP, ""),
    // Work in a folder (ADR 0892): the person's rules for commands, and how long a request goes on.
    ...Object.entries(CORE_WORK).map(([name, { key, fallback }]) =>
      mirrorSetting(settings, bridge, name, key, fallback),
    ),
  ];
  return {
    synced: Promise.all(mirrors.map((mirror) => mirror.synced)).then(() => undefined),
    stop: () => {
      for (const mirror of mirrors) mirror.stop();
    },
  };
}
