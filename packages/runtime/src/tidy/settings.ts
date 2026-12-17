/**
 * Settings › Eris voice › Work islands: what the desk does when a new window covers the window
 * in use (ADR 0803). The core's defaults declare the key (`core/defaults.ts`); only the person
 * changes it, and a change is in force for the next window that opens.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const MAKING_ROOM = "desk.windows.making-room";

/** Leave it, ask with a line, move it and say so, or move it without a word. */
export type MakingRoom = "off" | "ask" | "tell" | "quiet";
export const MAKING_ROOMS: readonly MakingRoom[] = ["off", "ask", "tell", "quiet"];

export const TIDY_SETTINGS: Record<string, SettingContribution> = {
  [MAKING_ROOM]: {
    kind: "string",
    choices: [...MAKING_ROOMS],
    default: "tell",
    description:
      "What the desk does when a window that just opened covers the window in use and there is free room beside it (ADR 0803): `off` leaves it, `ask` says so in the status line with a button that puts it beside, `tell` puts it beside and says so with Undo, `quiet` puts it beside and says nothing. Only the new window moves, never one the person placed, and it stays where it is when there is no free room. desk.windows.restore-arrangement puts it back.",
  },
};

/** What the desk does with a new window in the way; moving it and saying so, with no settings at all. */
export function makingRoomOf(settings: Pick<Settings, "get"> | undefined): MakingRoom {
  const value = settings?.get<unknown>(MAKING_ROOM);
  return MAKING_ROOMS.find((m) => m === value) ?? "tell";
}

/** Whether `keys`, as `Settings.onChange` gives them, change it. */
export const touchesMakingRoom = (keys: readonly string[]) => keys.includes(MAKING_ROOM);
