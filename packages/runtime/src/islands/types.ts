/**
 * What the desk keeps of her work's islands (ADR 0800): the windows each line of her work opened,
 * where each island lies on the canvas, and where the person was before going to one. Kept in the
 * store for this run of the desk only: a restart leaves the windows where they are, as the
 * person's own.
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
}

export const noIslands = (): IslandsState => ({
  owned: {},
  places: {},
  base: null,
  away: null,
  gone: [],
});
