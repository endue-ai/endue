// What the person chose about Fleet's notices (ADR 0543): a switch per reason, how long a finished
// run must have run to be told, the tones, the quiet hours and the reminder. A value out of its
// bounds reads as its default, as the desk lets a setting that fails fall back.
import { REASONS } from "./reasons.js";

/** The tones the app ships (ui/tones), made by tones.mjs. */
export const TONES = /** @type {const} */ (["needs-you", "finished", "failed"]);
/** Each reason's switch when the person has not set it: all on but a run gone quiet. */
const ON = { approval: true, answer: true, limit: true, failed: true, quiet: false, done: true };
/** The settings the notices read, by the names the app gives them. */
export const KEYS = [
  ...REASONS.map((reason) => `notify-${reason}`),
  "notify-after",
  "sound",
  "sounds",
  "quiet-hours",
  "quiet-approvals",
  "remind-after",
];
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/u;

/**
 * @typedef {import("./reasons.js").Reason} Reason
 * @typedef {{ start: number, end: number }} Hours minutes after midnight, in the desk's zone
 * @typedef {{ on: Record<Reason, boolean>, after: number, sound: string,
 *   sounds: Record<string, string>, quiet: Hours | null, approvals: boolean, remind: number }} Choices
 */

/** `HH:MM` as minutes after midnight, or null. @param {unknown} value */
const minutesOf = (value) => {
  const match = typeof value === "string" ? CLOCK.exec(value) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** A whole number from `min` to `max`, else `fallback`. */
const whole = (
  /** @type {unknown} */ value,
  /** @type {number} */ min,
  max = 10_080,
  fallback = 0,
) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;

/**
 * The choices from the settings' values, by the names KEYS lists.
 * @param {Record<string, unknown>} values
 * @returns {Choices}
 */
export function choicesOf(values) {
  const on = /** @type {Record<Reason, boolean>} */ (
    Object.fromEntries(
      REASONS.map((reason) => {
        const value = values[`notify-${reason}`];
        return [reason, typeof value === "boolean" ? value : ON[reason]];
      }),
    )
  );
  const hours = /** @type {{ start?: unknown, end?: unknown } | null | undefined} */ (
    values["quiet-hours"]
  );
  const start = minutesOf(hours?.start);
  const end = minutesOf(hours?.end);
  const sounds = values.sounds;
  return {
    on,
    after: whole(values["notify-after"], 0, 86_400, 60),
    sound: typeof values.sound === "string" ? values.sound : "none",
    sounds:
      sounds && typeof sounds === "object" && !Array.isArray(sounds)
        ? /** @type {Record<string, string>} */ (
            Object.fromEntries(Object.entries(sounds).filter(([, v]) => typeof v === "string"))
          )
        : {},
    // The same start and end is no time at all.
    quiet: start !== null && end !== null && start !== end ? { start, end } : null,
    approvals: values["quiet-approvals"] !== false,
    remind: whole(values["remind-after"], 0),
  };
}

/**
 * The tone a notice for `reason` plays, or null for none: the reason's own, else the one for all.
 * @param {Choices} choices
 * @param {Reason} reason
 */
export function toneFor(choices, reason) {
  const tone = choices.sounds[reason] ?? choices.sound;
  return TONES.includes(/** @type {any} */ (tone)) ? tone : null;
}

/**
 * The choices as the settings hold them now, kept up to date.
 * @param {{ get(key: string): Promise<unknown>, onChange(fn: (change: { key: string, value: unknown }) => void): unknown }} settings
 */
export async function watchChoices(settings) {
  const values = Object.fromEntries(
    await Promise.all(
      KEYS.map(async (key) => [key, await settings.get(key).catch(() => undefined)]),
    ),
  );
  let choices = choicesOf(values);
  settings.onChange(({ key, value }) => {
    if (!KEYS.includes(key)) return;
    values[key] = value;
    choices = choicesOf(values);
  });
  return () => choices;
}
