/**
 * desk.eris.approvals (ADR 0463): how often Eris's irreversible calls wait for the person. The core
 * holds those calls, so the runtime writes the person's choice to it as its own `eris.approvals`,
 * once the settings are in and after each change. Agents cannot change it (settings-commands.ts).
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { ERIS_APPROVALS } from "../core/defaults";
import type { Settings } from "../settings";
import { mirrorSetting } from "./language";

/** The setting in the core, which reads no value as `important`. */
export const CORE_ERIS_APPROVALS = "eris.approvals";

export function mirrorApprovals(
  settings: Pick<Settings, "get" | "onChange">,
  bridge: Pick<BridgeClient, "call">,
): { synced: Promise<void>; stop(): void } {
  return mirrorSetting(settings, bridge, ERIS_APPROVALS, CORE_ERIS_APPROVALS, "important");
}
