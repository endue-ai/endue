/**
 * How strongly Eris's work shows on the desk (ADR 0767): Settings › Eris voice › Work display.
 * `rich`: her threads grow out, a light runs along them, her errands' sparks fly and the frames she
 * uses glow fully, as ADR 0760 draws them. `calm`: the threads stand still and faint, nothing grows,
 * runs or breathes, her errands go as with reduced motion (her label beside her, nothing flies), and
 * a frame she uses glows at most half. `off`: no thread, margin tick, chip or frame glow from her
 * work; the tag in a window's title bar and her label beside her stay, so the person still sees who
 * works in a window. And whether a thread's latest line, or a baton passing, shows as a chip, and
 * whether her threads reach windows outside the desk (ADR 0790, `outside-threads.ts`). The
 * core's defaults declare them (`core/defaults.ts`); only the person changes them.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

export const THREADS_INTENSITY = "desk.eris.threads.intensity";
export const THREADS_CHIPS = "desk.eris.threads.chips";
export const THREADS_OUTSIDE = "desk.eris.threads.outside";
export const INTENSITIES = ["rich", "calm", "off"] as const;
export type Intensity = (typeof INTENSITIES)[number];

export const THREADS_SETTINGS: Record<string, SettingContribution> = {
  [THREADS_INTENSITY]: {
    kind: "string",
    default: "rich",
    choices: [...INTENSITIES],
    description:
      "How strongly Eris's work shows around the windows she uses (ADR 0767): rich, her threads move and her sparks fly; calm, the threads stand still and faint and frames glow at half; off, nothing is drawn around the windows, and only the title bar tag says she is at work.",
  },
  [THREADS_CHIPS]: {
    kind: "boolean",
    default: true,
    description:
      "A thread of Eris's work shows its latest line, such as how many messages she found, or a baton passing between agents, as a chip over the open desk (ADR 0767). Off, no chip shows.",
  },
  [THREADS_OUTSIDE]: {
    kind: "boolean",
    default: true,
    description:
      "Eris's threads reach windows outside the desk too, windows popped out of it and other apps' windows she works in, drawn calm over other apps while she is at them (ADR 0790). Off, her work shows on the desk only.",
  },
};

/** How brightly a frame she uses may glow, at each strength. */
export const GLOW_MOST: Record<Intensity, number> = { rich: 1, calm: 0.5, off: 0 };
/** How clear a thread's dots are, of how clear they are when rich. */
export const FAINT: Record<Intensity, number> = { rich: 1, calm: 0.6, off: 0 };

type Read = Pick<Settings, "get">;

/** The strength set, `rich` for anything else; `rich` with no settings at all. */
export function intensityOf(settings: Read | undefined): Intensity {
  const value = settings?.get<unknown>(THREADS_INTENSITY);
  return INTENSITIES.find((i) => i === value) ?? "rich";
}

/** Whether chips show. */
export const chipsOn = (settings: Read | undefined) =>
  settings?.get<unknown>(THREADS_CHIPS) !== false;

/** Whether her threads reach windows outside the desk (ADR 0790). */
export const outsideOn = (settings: Read | undefined) =>
  settings?.get<unknown>(THREADS_OUTSIDE) !== false;

/** Whether her work moves at `intensity`, with `reduced` motion as desk.theme says. */
export const movesAt = (intensity: Intensity, reduced: boolean) => !reduced && intensity === "rich";

/** Whether `keys`, as `Settings.onChange` gives them, change how her work shows. */
export const touchesThreads = (keys: readonly string[]) =>
  keys.some((key) => key === THREADS_INTENSITY || key === THREADS_CHIPS || key === THREADS_OUTSIDE);
