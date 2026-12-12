/**
 * Eris's fixed lines that ship recorded (ADR 0697): what she says when she did not catch a voice,
 * has no microphone, cannot turn speech into words, or got no answer. They are rendered ahead of time
 * in her own voice (Qwen3-TTS, Aiden, ADR 0446) by `scripts/eris-voice/record-eris.mjs`, so a desk
 * without the local voice, or one that cannot run it, still says them in her voice and not the
 * system's. `apps/eris/ui/recordings/lines.json` keeps the words each clip says.
 */
import type { Language } from "@endue-ai/bridge";
import { erisText } from "./copy";

/** The message ids recorded, under `eris.`. */
export const RECORDED_LINES = [
  "talk.nothing",
  "talk.refused",
  "talk.unheard",
  "talk.speechRefused",
  "talk.failed",
] as const;

/** The languages the clips ship in: those of the local voice. */
export const RECORDED_LANGUAGES: readonly Language[] = ["en", "ko"];

/** A clip's name, without `.wav`: what the shell's player accepts (`[A-Za-z0-9-]`, at most 64). */
export const clipKey = (lang: Language, id: (typeof RECORDED_LINES)[number]) =>
  `${lang}-eris-${id.replaceAll(".", "-")}`;

/** The clip that says `text` in `lang`, or undefined when no recording says exactly that. */
export function recordedClip(text: string, lang: Language): string | undefined {
  if (!RECORDED_LANGUAGES.includes(lang)) return undefined;
  const id = RECORDED_LINES.find((line) => erisText(lang, line) === text);
  return id ? clipKey(lang, id) : undefined;
}
