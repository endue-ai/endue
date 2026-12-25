/**
 * How each of her spoken answers ended (ADR 0906): how many sentences her voice said, how many it
 * did not and why (slow, failed, refused, a clip that would not play, endue AI resting, nothing to
 * read), and whether the answer ran to its end, was cut in on, or was stopped and by what. She
 * stopped mid-answer and nothing on the desk said why: the last twenty are kept in shell storage,
 * and `desk.eris.voice.endings` reads them back, to her or to the person.
 */
import type { Commands } from "../commands";

export const ENDINGS_KEY = "eris.voice-endings";
export const ENDINGS_COMMAND = "desk.eris.voice.endings";
const KEPT = 20;

/** Why a sentence went unsaid: endue AI's own reasons, or the desk's. */
export type Unsaid =
  | "timeout"
  | "failed"
  | "invalid"
  | "closed"
  | "signed_out"
  | "unsupported"
  | "clip"
  | "resting"
  | "nothing";

export interface VoiceEnding {
  at: number;
  lang: string;
  /** Sentences of the answer handed to her voice, and how many it said. */
  sentences: number;
  voiced: number;
  unsaid: Partial<Record<Unsaid, number>>;
  /** done: said to its end; cut: the person cut in; stopped: `why` names what stopped it. */
  ended: "done" | "cut" | "stopped";
  why?: string;
  /** The sentence it ended on, from 0, when it did not run to its end. */
  stoppedAt?: number;
}

export interface EndingsStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

const endingsOf = (value: unknown): VoiceEnding[] =>
  Array.isArray(value)
    ? value.filter((e): e is VoiceEnding => !!e && typeof e === "object" && "ended" in e)
    : [];

/** The endings kept in `store`; `add` keeps one more, oldest dropped past twenty. */
export function voiceEndings(store?: EndingsStore) {
  let writing: Promise<void> = Promise.resolve();
  const list = async () =>
    endingsOf(store ? await store.get<unknown>(ENDINGS_KEY).catch(() => undefined) : []);
  return {
    list,
    add(ending: VoiceEnding): Promise<void> {
      if (!store) return Promise.resolve();
      writing = writing
        .then(async () => store.set(ENDINGS_KEY, [...(await list()), ending].slice(-KEPT)))
        .catch(() => {});
      return writing;
    },
  };
}

/** A running count for one answer, ended once. */
export function endingCounter(lang: string, now: () => number, told?: (e: VoiceEnding) => void) {
  const unsaid: VoiceEnding["unsaid"] = {};
  let voiced = 0;
  let done = false;
  return {
    voiced(): void {
      voiced += 1;
    },
    unsaid(why: Unsaid): void {
      unsaid[why] = (unsaid[why] ?? 0) + 1;
    },
    end(sentences: number, ended: VoiceEnding["ended"], at?: number, why?: string): void {
      if (done || sentences === 0) return;
      done = true;
      told?.({
        at: now(),
        lang,
        sentences,
        voiced,
        unsaid: { ...unsaid },
        ended,
        ...(why ? { why } : {}),
        ...(ended !== "done" && at !== undefined ? { stoppedAt: at } : {}),
      });
    },
  };
}

/** `desk.eris.voice.endings`, read-only: the latest first, at most `limit` (5 by default). */
export function defineVoiceEndings(
  commands: Pick<Commands, "define">,
  list: () => Promise<VoiceEnding[]>,
  title: string | (() => string) = "Eris: how her answers ended",
): () => void {
  return commands.define(ENDINGS_COMMAND, {
    title,
    keywords: ["voice", "stopped", "speech", "목소리", "말 멈춤", "음성"],
    owner: "desk",
    run: async (args) => {
      const asked = Number((args as { limit?: unknown } | undefined)?.limit);
      const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, 20) : 5;
      return { endings: (await list()).slice(-limit).reverse() };
    },
    agent: {
      description:
        "How each of your last spoken answers ended, latest first: sentences handed to your voice, how many it said, why the others went unsaid (timeout, failed, invalid, closed, signed_out, unsupported, clip, resting, nothing to read) and whether the answer ran to its end, was cut in on, or was stopped and by what. Use it when the person asks why you stopped talking or went quiet.",
      args: {
        type: "object",
        properties: { limit: { type: "integer", minimum: 1, maximum: 20 } },
        additionalProperties: false,
      },
      readOnly: true,
    },
  });
}
