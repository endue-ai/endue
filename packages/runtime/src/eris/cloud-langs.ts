/**
 * The languages endue AI is asked to hear and speak in (ADR 0874): each of the desk's six, though
 * endue AI may not have them all yet. One it answers `unsupported` rests, so the desk asks for it
 * once in ten minutes rather than with every line, and speaks it the day endue AI does, with no new
 * desk. One gate per desk, shared by her voice, her acks and her ear.
 */
import { LANGUAGES } from "@endue-ai/bridge";
import type { CloudMissReason } from "./cloud-voice";

/** The languages endue AI is asked for: the desk's own (ADR 0493). */
export const CLOUD_LANGS: readonly string[] = LANGUAGES;
/** Those endue AI is known to have: an `unsupported` in one is about that one sentence. */
const SERVED: readonly string[] = ["ko", "en"];
/** After endue AI answered it does not have a language, that language rests this long. */
export const LANG_REST_MS = 600_000;

export interface CloudLangs {
  /** Whether endue AI is asked for `lang` now: one of the desk's, and not resting. */
  open(lang: string): boolean;
  /** endue AI has `lang`: known to, or it spoke it in this session. Until then, ask one at a time. */
  has(lang: string): boolean;
  /** endue AI missed a line in `lang`: one it does not have rests. */
  missed(lang: string, reason: CloudMissReason): void;
  /** endue AI spoke a sentence in `lang`. */
  spoke(lang: string): void;
}

export function cloudLangs(now: () => number = Date.now): CloudLangs {
  const spoken = new Set(SERVED);
  const restingUntil = new Map<string, number>();
  const has = (lang: string) => spoken.has(lang);
  return {
    open: (lang) => CLOUD_LANGS.includes(lang) && now() >= (restingUntil.get(lang) ?? 0),
    has,
    missed(lang, reason) {
      if (reason === "unsupported" && !has(lang)) restingUntil.set(lang, now() + LANG_REST_MS);
    },
    spoke(lang) {
      spoken.add(lang);
      restingUntil.delete(lang);
    },
  };
}
