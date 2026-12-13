/**
 * The voice check on a spoken approval (ADR 0613). While a voice is learned (`voice-print.ts`), the
 * number of a tier 3 question said aloud goes ahead only when the line is in that voice; otherwise
 * she asks for the number typed. Without the line's audio, with too little of it, or when the
 * check fails or the model is gone, the voice is not confirmed. A spoken no or later, a typed
 * answer and tier 2 questions are never checked, and nothing is checked while no voice is learned.
 * The line's audio is heard on this computer and dropped; it is never kept.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { readAnswer } from "./ask-answer";
import type { Ask } from "./asks";
import { sayingsOf, type VoicePrint } from "./voice-print";

/** A line with less audio than this (0.4 s at 16 kHz) is no voice to tell. */
const LEAST_SAMPLES = 6_400;

export interface VoiceGate {
  /** Whether `line`, said for the question in front, is the number that approves it. */
  wants(front: { ask: Ask; code?: number }, line: string, lang: Language): boolean;
  /** Whether the line's voice is the learned one; true while no voice is learned. */
  confirm(voice: Int16Array | undefined): Promise<boolean>;
}

/** The gate over the voice `print` gives, read at each check, and the core's store of it. */
export function voiceGate(
  print: () => VoicePrint | undefined,
  core: Pick<BridgeClient, "call">,
): VoiceGate {
  return {
    wants(front, line, lang) {
      if (front.ask.tier !== 3 || front.code === undefined) return false;
      const read = readAnswer(line, lang);
      return read?.kind === "number" && read.n === front.code;
    },
    async confirm(voice) {
      // Unread, the store may hold a voice: the line is checked, and fails closed.
      if ((await sayingsOf(core)) === 0) return true;
      const learned = print();
      if (!learned || !voice || voice.length < LEAST_SAMPLES) return false;
      return learned.check(voice).then(
        (heard) => heard.same,
        () => false,
      );
    },
  };
}
