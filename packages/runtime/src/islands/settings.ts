/**
 * Settings › Eris voice › Work islands (ADR 0800): whether the windows her work opens gather in an
 * island beside the person's. Off, they open where every window opens and no island shows. The
 * core's defaults declare it (`core/defaults.ts`); only the person changes it.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const ISLANDS_ON = "desk.islands.on";

export const ISLANDS_SETTINGS: Record<string, SettingContribution> = {
  [ISLANDS_ON]: {
    kind: "boolean",
    default: true,
    description:
      "A window that opens because one of Eris's tools needed its app gathers with the rest of that request's windows in a work island beside the windows the person uses, and a card on the desk says how each piece of the work stands (ADR 0800). Off, such windows open where every window opens and no island shows.",
  },
};

/** Whether her work's windows gather in islands; on with no settings at all. */
export const islandsOn = (settings: Pick<Settings, "get"> | undefined): boolean =>
  settings?.get<unknown>(ISLANDS_ON) !== false;

/** Whether `keys`, as `Settings.onChange` gives them, turn the islands on or off. */
export const touchesIslands = (keys: readonly string[]) => keys.includes(ISLANDS_ON);
