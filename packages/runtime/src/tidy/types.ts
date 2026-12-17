/**
 * What the desk keeps of its tidying (ADR 0803): what each tidy, each "only these" and each
 * window it made room for replaced, so "as before" puts it back, in the order they happened with
 * the window manager's own tile and cascade (ADR 0116) marked between. Kept in the store for this
 * run of the desk only.
 */
import type { DesktopId } from "../modes/types";
import type { Rect } from "../wm/types";

/** Tidy: the windows in sight without overlap. Feature: only these. Room: one window beside another. */
export type TidyKind = "tidy" | "feature" | "room";

/** Where a window was before it was moved. */
export interface Before extends Rect {
  id: string;
}

/** What one tidying replaced: what its command answers and "as before" takes back (ADR 0077). */
export interface Tidied {
  desktop: DesktopId;
  entry: string;
  kind: TidyKind;
  /** Every window it moved, where it was. */
  windows: Before[];
  /** The windows it put in the drawer. */
  away: string[];
}

/** A tile or cascade of the window manager's, which keeps what it replaced itself. */
export interface Arrangement {
  desktop: DesktopId;
  entry: string;
  kind: "tile" | "cascade";
}

export interface TidyState {
  /** What can be put back, the last first; twenty a desktop. */
  log: (Tidied | Arrangement)[];
}

export const noTidy = (): TidyState => ({ log: [] });

const KINDS: readonly string[] = ["tidy", "feature", "room"];

/** Whether `value` is what a tidying of the desk's answered, not the window manager's. */
export const isTidied = (value: unknown): value is Tidied =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as Tidied).entry === "string" &&
  KINDS.includes((value as Tidied).kind) &&
  Array.isArray((value as Tidied).windows);
