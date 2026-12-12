/**
 * Reading the room's desk settings (ADR 0630): a switch per signal, all on, and what her HUD does
 * while the screen is shared. The core reads them (owner `desk`, without the `desk.` prefix) at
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
];

/** The desk setting that switches `signal` on or off. */
export const switchKey = (signal: AttentionSignal) => `desk.eris.attention.${signal}`;
/** What her HUD does while the screen is shared: `nothing` or `hud`. */
export const WHILE_SHARING = "desk.eris.attention.while-sharing";
export const WHILE_SHARING_CHOICES = ["nothing", "hud"] as const;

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
};
