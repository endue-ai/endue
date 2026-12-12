/**
 * Progress lines' desk settings (JV-25, ADR 0670): whether she says them aloud for a spoken task,
 * how often at most, and whether her card and HUD show the percentage. The core's defaults declare
 * them (spread into `core/defaults.ts`); Settings › Eris voice › Progress shows them
 * (`settings-ui/eris-progress.ts`). Only the person changes them.
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";

/** The interval between progress lines, by default and its bounds, in seconds. */
export const EVERY_S = 15;
export const EVERY_MIN_S = 10;
export const EVERY_MAX_S = 120;

export const PROGRESS_VOICE = "desk.eris.progress.voice";
export const PROGRESS_EVERY = "desk.eris.progress.every";
export const PROGRESS_PERCENT = "desk.eris.progress.percent";
/** The intervals Settings offers, in seconds. */
export const EVERY_CHOICES = [10, 15, 30, 60] as const;

export const PROGRESS_SETTINGS: Record<string, SettingContribution> = {
  [PROGRESS_VOICE]: {
    kind: "boolean",
    default: true,
    description:
      "While a task of Eris's that you asked by voice runs longer than 8 seconds, she says how far along she is in one short line at each milestone (ADR 0670). Off, the line only shows on her card and HUD.",
  },
  [PROGRESS_EVERY]: {
    kind: "integer",
    default: EVERY_S,
    minimum: EVERY_MIN_S,
    maximum: EVERY_MAX_S,
    description: "The least seconds between two of Eris's progress lines (ADR 0670).",
  },
  [PROGRESS_PERCENT]: {
    kind: "boolean",
    default: true,
    description:
      "Eris's card and HUD show how far along a task is as a percentage with a bar, when its steps are known (ADR 0670). Off, the count alone.",
  },
};

type Read = Pick<Settings, "get">;

export const progressVoice = (s: Read) => s.get<unknown>(PROGRESS_VOICE) !== false;
export const progressPercent = (s: Read) => s.get<unknown>(PROGRESS_PERCENT) !== false;
/** The interval in seconds, within its bounds. */
export function progressEvery(s: Read): number {
  const n = s.get<unknown>(PROGRESS_EVERY);
  if (typeof n !== "number" || !Number.isFinite(n)) return EVERY_S;
  return Math.min(EVERY_MAX_S, Math.max(EVERY_MIN_S, Math.round(n)));
}
