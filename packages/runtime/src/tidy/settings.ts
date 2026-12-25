/**
 * Settings › Eris voice › Work islands: what the desk does when a new window covers the window
 * in use (ADR 0803), and when the windows pile up (ADR 0814). The core's defaults declare the key (`core/defaults.ts`); only the person
 * changes it, and a change is in force for the next window that opens.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const MAKING_ROOM = "desk.windows.making-room";

/** Leave it, ask with a line, move it and say so, or move it without a word. */
export type MakingRoom = "off" | "ask" | "tell" | "quiet";
export const MAKING_ROOMS: readonly MakingRoom[] = ["off", "ask", "tell", "quiet"];

export const PILING = "desk.windows.piling";

/** Leave the pile, offer to lay it out, or lay it out and say so with Undo. */
export type Piling = "off" | "ask" | "tidy";
export const PILINGS: readonly Piling[] = ["off", "ask", "tidy"];

export const TIDY_SETTINGS: Record<string, SettingContribution> = {
  [MAKING_ROOM]: {
    kind: "string",
    choices: [...MAKING_ROOMS],
    default: "tell",
    description:
      "What the desk does when a window that just opened covers the window in use and there is free room beside it (ADR 0803): `off` leaves it, `ask` says so in the status line with a button that puts it beside, `tell` puts it beside and says so with Undo, `quiet` puts it beside and says nothing. Only the new window moves, never one the person placed, and it stays where it is when there is no free room. desk.windows.restore-arrangement puts it back.",
  },
  [PILING]: {
    kind: "string",
    choices: [...PILINGS],
    default: "ask",
    description:
      "What the desk does when a window opens and three or more of the windows in sight are mostly hidden behind others (ADR 0814): `ask` offers in the status line to lay them out side by side (desk.windows.tidy), `tidy` lays them out and says so with Undo, `off` leaves them. desk.windows.restore-arrangement puts them back.",
  },
};

/** What the desk does with a pile of windows; offering to lay it out, with no settings at all. */
export function pilingOf(settings: Pick<Settings, "get"> | undefined): Piling {
  const value = settings?.get<unknown>(PILING);
  return PILINGS.find((m) => m === value) ?? "ask";
}

/** What the desk does with a new window in the way; moving it and saying so, with no settings at all. */
export function makingRoomOf(settings: Pick<Settings, "get"> | undefined): MakingRoom {
  const value = settings?.get<unknown>(MAKING_ROOM);
  return MAKING_ROOMS.find((m) => m === value) ?? "tell";
}

/** Whether `keys`, as `Settings.onChange` gives them, change it. */
export const touchesMakingRoom = (keys: readonly string[]) =>
  keys.includes(MAKING_ROOM) || keys.includes(PILING);
