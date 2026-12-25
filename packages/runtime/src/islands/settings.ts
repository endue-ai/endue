/**
 * Settings › Eris voice › Work islands: whether the windows her work opens gather in an island
 * beside the person's (ADR 0800), and how she closes the ones her work is done with (ADR 0802).
 * Off, they open where every window opens, no island shows and she closes none. The core's
 * defaults declare both (`core/defaults.ts`); only the person changes them.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const ISLANDS_ON = "desk.islands.on";
export const ISLANDS_CLOSING = "desk.islands.closing";

/** How she closes a window her work is done with: after the person's word, saying so, or quietly. */
export type Closing = "ask" | "tell" | "quiet";
export const CLOSINGS: readonly Closing[] = ["ask", "tell", "quiet"];

export const ISLANDS_SETTINGS: Record<string, SettingContribution> = {
  [ISLANDS_ON]: {
    kind: "boolean",
    default: true,
    description:
      "A window that opens because one of Eris's tools needed its app gathers with the rest of that request's windows in a work island beside the windows the person uses, and a card on the desk says how each piece of the work stands (ADR 0800). Off, such windows open where every window opens and no island shows.",
  },
  [ISLANDS_CLOSING]: {
    kind: "string",
    choices: [...CLOSINGS],
    default: "tell",
    description:
      "How Eris closes a window of a work island once her work is done with it (ADR 0802): `ask` lists such windows on the island's card and she asks once when the work ends, `tell` closes them and the card says how many, `quiet` closes them and says nothing. She never closes a window the person used, moved, pinned or reopened, one with unsaved changes, or one where she made something. What she closed reopens from the card.",
  },
};

/** Whether her work's windows gather in islands; on with no settings at all. */
export const islandsOn = (settings: Pick<Settings, "get"> | undefined): boolean =>
  settings?.get<unknown>(ISLANDS_ON) !== false;

/** How she closes the windows her work is done with; saying so, with no settings at all. */
export function closingOf(settings: Pick<Settings, "get"> | undefined): Closing {
  const value = settings?.get<unknown>(ISLANDS_CLOSING);
  return CLOSINGS.find((c) => c === value) ?? "tell";
}

/** Whether `keys`, as `Settings.onChange` gives them, turn the islands on or off. */
export const touchesIslands = (keys: readonly string[]) => keys.includes(ISLANDS_ON);

/** Whether `keys` change how she closes windows. */
export const touchesClosing = (keys: readonly string[]) =>
  keys.includes(ISLANDS_CLOSING) || keys.includes(ISLANDS_ON);
