/** How long her spoken turn waits, listens and shows each phase (`talk.ts`). */

/** Nothing heard for this long ends listening. */
export const NO_SPEECH_MS = 8000;
/** A guard, not a limit on a line: a long dictated line runs on until its pause (ADR 0611). */
export const MAX_LISTEN_MS = 180_000;
/** Hands-free: words that stood unchanged this long are tried as a command before the line ends. */
export const HOLD_MS = 350;
/** Thinking shows at least this long, so the change reads even when the answer is instant. */
export const MIN_THINK_MS = 300;
