/**
 * Reading the room's desk settings (ADR 0630): a switch per signal, all on, what her HUD does
 * while the screen is shared, and the away time (ADR 0631). The core reads them (owner `desk`, without the `desk.` prefix) at
 * every reading; Settings › Eris voice writes them.
 */
import type { AttentionSignal, SettingContribution } from "@endue-ai/bridge";

/** Every signal, in the order the core lists them. */
export const SIGNALS: readonly AttentionSignal[] = [
  "meeting",
  "sharing",
  "presenting",
  "speaking",
  "typing",
  "focus",
  "idle",
  "away",
];

/** The desk setting that switches `signal` on or off. */
export const switchKey = (signal: AttentionSignal) => `desk.eris.attention.${signal}`;
/** What her HUD does while the screen is shared: `nothing` or `hud`. */
export const WHILE_SHARING = "desk.eris.attention.while-sharing";
export const WHILE_SHARING_CHOICES = ["nothing", "hud"] as const;
/** The away time, in minutes (ADR 0631), and the choices Settings offers. */
export const AWAY_AFTER = "desk.eris.attention.away-after";
export const AWAY_CHOICES = [1, 2, 5, 10, 15, 30, 60] as const;

export const ATTENTION_SETTINGS: Record<string, SettingContribution> = {
  ...Object.fromEntries(
    SIGNALS.map((signal): [string, SettingContribution] => [
      switchKey(signal),
      {
        kind: "boolean",
        default: true,
        description: `Reading the room (ADR 0630): whether the desk counts "${signal}" when it decides if Eris may speak first. Off, it never holds.`,
      },
    ]),
  ),
  [WHILE_SHARING]: {
    kind: "string",
    default: "nothing",
    choices: [...WHILE_SHARING_CHOICES],
    description:
      "What Eris's HUD does while the screen is shared or recorded (ADR 0630): nothing hides it; hud keeps it, though macOS 15.4 and later may capture it in the share.",
  },
  [AWAY_AFTER]: {
    kind: "integer",
    default: 5,
    minimum: 1,
    maximum: 60,
    description:
      "Minutes without a key, a click or her name before Eris counts you away (ADR 0631): she holds what she would say and tells you in one line when you are back. A locked or sleeping screen is away at once.",
  },
};
