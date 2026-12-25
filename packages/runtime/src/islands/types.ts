/**
 * What the desk keeps of her work's islands (ADR 0800): the windows each line of her work opened,
 * where each island lies on the canvas, where the person was before going to one, and the windows
 * she closed once her work was done with them (ADR 0802). Kept in the store for this run of the
 * desk only: a restart leaves the windows where they are, as the person's own.
 */
import type { Offset, Rect } from "../wm/types";

/** A window a line of her work opened. */
export interface Owned {
  /** The line of her work it belongs to: its first task's key (`eris/tasks.ts` `lineOf`). */
  line: number;
  /** Where the island put it last, on the canvas. */
  at?: Rect;
  /** The person moved or resized it since: theirs to place, the island lays it out no more. */
  moved?: true;
  /**
   * The person made it theirs (ADR 0802): they put the keys in it, or brought it back after she
   * closed it. She closes it no more.
   */
  kept?: true;
}

/** A window she closed once her work was done with it (ADR 0802): what its row says, and reopens. */
export interface Closed {
  /** The window, by the id the log of closed windows keeps it under (`eris-context/closed.ts`). */
  id: string;
  line: number;
  title: string;
  /** The app it showed, for its mark. */
  app?: string;
  /** On the desk's ticker, when she closed it. */
  at: number;
  /** She closed it without a word (`desk.islands.closing` `quiet`): the card does not say so. */
  quiet?: true;
}

/** An island's region on the canvas, and which place in the row of islands it has, from 1. */
export interface Place extends Rect {
  slot: number;
}

/** An island's region and the desktop whose canvas it lies on. */
export interface Placed extends Place {
  desktop: string;
}

export interface IslandsState {
  /** The windows her work opened, by window. */
  owned: Record<string, Owned>;
  /** Each island's region, by its line. */
  places: Record<number, Placed>;
  /** The view the islands lie beside: its free area on the canvas, kept while any island has a place. */
  base: Rect | null;
  /** The island the person went to, and the pan to come back to; null at their own work. */
  away: { line: number; home: Offset } | null;
  /** The islands the person put away: their lines show no card, their windows are ordinary again. */
  gone: number[];
  /** The windows her work is done with that wait for the person's word before they close. */
  spare: string[];
  /** The windows she closed, the last first, while their line is in the task list. */
  closed: Closed[];
}

export const noIslands = (): IslandsState => ({
  owned: {},
  places: {},
  base: null,
  away: null,
  gone: [],
  spare: [],
  closed: [],
});
