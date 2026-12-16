// What an answer showed (ADR 0760): where an invocation read or wrote (`focus`), in the app's own
// window or, through computer.*, in another app's window by its OS number (ADR 0792), and one line
// of what it found or did (`gist`), for the desk to show Eris at work there from outside the window.
// A handler returns `answerWith(result, { focus, gist })`; the SDK answers the result as ever and
// sends both beside it in cmd.answer, fitted to the contract, so a region off the window or a long
// line never costs the answer. `focusOn` measures elements of the page.
import type { CmdFocus, CmdFocusKind, CmdFocusRegion } from "@endue-ai/bridge";

/** What a handler says its answer showed: both optional, both checked before they go. */
export interface AnswerShown {
  focus?: CmdFocus;
  /** One line, at most 40 characters: a number, a name, a time. Never a secret or a whole result. */
  gist?: string;
}

/** The longest gist, in characters (`CmdGist`). */
export const GIST_MAX = 40;
/** The most regions one answer marks (`CmdFocus`). */
export const REGIONS_MAX = 8;

const BRAND = Symbol.for("@endue-ai/app-sdk.answer");

/** A handler's answer with what it showed; `answerWith` makes one. */
export interface Answer {
  readonly [BRAND]: true;
  readonly result: unknown;
  readonly shown: AnswerShown;
}

/** The answer `result`, with where in the window it lies and one line of it (ADR 0760). */
export const answerWith = (result: unknown, shown: AnswerShown): Answer => ({
  [BRAND]: true,
  result,
  shown,
});

/** Whether a handler's return is an `answerWith` answer. */
export const isAnswer = (value: unknown): value is Answer =>
  typeof value === "object" && value !== null && (value as Partial<Answer>)[BRAND] === true;

/** A box in the page's CSS pixels, as `getBoundingClientRect` gives it. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The size of the window's page: the surface the regions are in. */
export interface Viewport {
  width: number;
  height: number;
}

const SURFACE = /^[a-z][a-z0-9-]*$/;
const ORIGIN = { x: 0, y: 0 };

/** `box` cut to the viewport (and to `from`'s top left), or undefined when nothing of it shows. */
const within = (
  box: Box,
  view: Viewport,
  from: { x: number; y: number } = ORIGIN,
): Box | undefined => {
  const { x, y, width, height } = box;
  if (![x, y, width, height].every(Number.isFinite)) return undefined;
  const left = Math.max(0, from.x, x);
  const top = Math.max(0, from.y, y);
  const right = Math.min(view.width, x + width);
  const bottom = Math.min(view.height, y + height);
  if (right - left < 1 || bottom - top < 1) return undefined;
  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.max(1, Math.round(right - left)),
    height: Math.max(1, Math.round(bottom - top)),
  };
};

/** The page's size: the window's, or unbounded where there is no window (a test in Node). */
const pageSize = (): Viewport =>
  typeof window === "undefined"
    ? { width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY }
    : { width: window.innerWidth, height: window.innerHeight };

/**
 * The regions of `boxes` (page pixels) that show in `view`, the page when absent: the first eight,
 * or no focus when none does.
 */
export function focusOfBoxes(
  boxes: Iterable<Box | null | undefined>,
  kind: CmdFocusKind,
  view: Viewport = pageSize(),
  surface?: string,
): CmdFocus | undefined {
  const regions: CmdFocusRegion[] = [];
  for (const box of boxes) {
    const seen = box && within(box, view);
    if (seen) regions.push({ ...seen, kind });
    if (regions.length === REGIONS_MAX) break;
  }
  if (regions.length === 0) return undefined;
  return surface && SURFACE.test(surface) ? { surface, regions } : { regions };
}

/** How `focusOn` measures: the surface (main when absent), and a box that clips, such as a list. */
export interface FocusOptions {
  surface?: string;
  /** Only what shows inside this element counts: rows scrolled out of a list are not marked. */
  within?: Element | null;
}

/** Where `elements` lie in this page, as an answer's focus: the parts of them that show. */
export function focusOn(
  elements: Iterable<Element | null | undefined>,
  kind: CmdFocusKind,
  options: FocusOptions = {},
): CmdFocus | undefined {
  if (typeof window === "undefined") return undefined;
  const page = pageSize();
  const clip = options.within?.getBoundingClientRect();
  const boxes = [...elements].map((element) => {
    const box = element?.getBoundingClientRect();
    if (!box || !clip) return box;
    return within(box, { width: clip.x + clip.width, height: clip.y + clip.height }, clip);
  });
  return focusOfBoxes(boxes, kind, page, options.surface);
}

/** One focus of several parts measured apart (a list's rows and a reader): the first eight regions. */
export function joinFocus(...parts: Array<CmdFocus | undefined>): CmdFocus | undefined {
  const given = parts.filter((part): part is CmdFocus => part !== undefined);
  const regions = given.flatMap((part) => part.regions).slice(0, REGIONS_MAX);
  const surface = given[0]?.surface;
  if (regions.length === 0) return undefined;
  return surface ? { surface, regions } : { regions };
}

/** `text` as a gist: one line, cut to 40 characters with an ellipsis, or none when empty. */
export function gistOf(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const line = [...text.replace(/\s+/g, " ").trim()];
  if (line.length === 0) return undefined;
  return line.length <= GIST_MAX ? line.join("") : `${line.slice(0, GIST_MAX - 1).join("")}…`;
}

/**
 * `shown` as cmd.answer carries it: a focus with only regions that fit the contract (on the page,
 * of a known kind, at most eight), and a gist only beside a result.
 */
export function fitShown(shown: AnswerShown | undefined, hasResult: boolean): AnswerShown {
  const out: AnswerShown = {};
  const given = shown?.focus;
  if (given && Array.isArray(given.regions)) {
    const regions = given.regions
      .filter((r) => r && (r.kind === "read" || r.kind === "write"))
      .flatMap((r) => {
        const seen = within(r, {
          width: Number.POSITIVE_INFINITY,
          height: Number.POSITIVE_INFINITY,
        });
        return seen ? [{ ...seen, kind: r.kind }] : [];
      })
      .slice(0, REGIONS_MAX);
    if (regions.length > 0) {
      // Another app's window (ADR 0792), else a surface of the provider's own.
      const window = given.window;
      const other = typeof window === "number" && Number.isInteger(window) && window >= 0;
      const surface = typeof given.surface === "string" && SURFACE.test(given.surface);
      out.focus = other
        ? { window, regions }
        : surface
          ? { surface: given.surface, regions }
          : { regions };
    }
  }
  const gist = hasResult ? gistOf(shown?.gist) : undefined;
  if (gist) out.gist = gist;
  return out;
}
