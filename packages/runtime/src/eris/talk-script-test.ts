// A spoken turn on a clock the test moves, for the tests of how long Eris takes to answer (ADR
// 0611): the person speaks until `speaksUntil`, the recogniser gives the final words `finalMs`
// after the line is closed, the brain streams `stream` (each part `at` ms after it was asked) and
// is whole at `endsAt`, and her voice sounds a sentence `synthesisMs` after it is handed one. With
// `commandsMs`, hands-free use tries the line as a command for that long and finds none. A slow
// voice shows a sentence `showsMs` after it is handed one, before it sounds; an unvoiced one never
// sounds it. With `final`, the ear says how the final words compared with what stood (ADR 0878).
// Every frame is 10 ms. It is not a test file itself.
import type { Language } from "@endue-ai/bridge";
import type { Bands } from "../bridge/types";
import type { FinalWords } from "./final-words";
import { type Ear, type Reply, Talk } from "./talk";
import type { HandsFreeHeard, Measured, SpeechQueue, TalkDeps } from "./talk-types";

const SILENT: Bands = [0, 0, 0, 0, 0, 0, 0, 0, 0];
const LOUD: Bands = [0.3, 0.4, 0.4, 0.5, 0.5, 0.4, 0.3, 0.2, 0.1];
export const FRAME_MS = 10;

export interface TurnScript {
  line: string;
  lang?: Language;
  /** The person is heard until this time (ms); their last word is the frame before it. */
  speaksUntil?: number;
  /** How long after the line closes its final words come; 0 for at once. */
  finalMs?: number;
  /** What the brain has said so far, `at` ms after the line went to it. */
  stream: { at: number; text: string }[];
  /** When the brain's answer is whole, ms after the line went to it; its text is the last part's. */
  endsAt: number;
  /** How long after a sentence is handed to her voice it sounds. */
  synthesisMs?: number;
  /** Her voice shows a sentence this long after it is handed one, while its audio is slow. */
  showsMs?: number;
  /** Her voice says nothing: at `synthesisMs` each sentence begins as soul text only. */
  unvoiced?: boolean;
  /** How the ear says the final words compared with the words that stood. */
  final?: FinalWords;
  /** Hands-free use is on, and finds no command in the final line after this long (ms). */
  commandsMs?: number;
  /** How long the turn runs, ms. */
  until?: number;
  /** More deps, over the script's own. */
  deps?: Partial<TalkDeps>;
}

export interface TurnRun {
  /** The person's last word (ms). */
  last: number;
  /** When each sentence began to sound, with its text. */
  sounded: { at: number; text: string }[];
  /** When each soul text line showed, with its text. */
  shown: { at: number; text: string }[];
  measured: Measured[];
  talk: Talk;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

/** Runs one turn of `script` from a click at 0, frame by frame. */
export async function runTurn(script: TurnScript): Promise<TurnRun> {
  const speaksUntil = script.speaksUntil ?? 1000;
  const synthesisMs = script.synthesisMs ?? 200;
  let now = 0;
  const due: { at: number; run: () => void }[] = [];
  const later = (ms: number, run: () => void) => due.push({ at: now + ms, run });
  const run: Omit<TurnRun, "talk" | "last"> = { sounded: [], shown: [], measured: [] };
  const ear: Ear = {
    live: true,
    words: true,
    bands: (at) => (at < speaksUntil ? LOUD : SILENT),
    interim: () => script.line,
    final: () => script.final,
    close: () =>
      new Promise<string>((resolve) => {
        if (!script.finalMs) return resolve(script.line);
        later(script.finalMs, () => resolve(script.line));
      }),
  };
  const queue = (): SpeechQueue => {
    const begins: ((index: number, text: string, exact: boolean) => void)[] = [];
    const shows: ((index: number, text: string) => void)[] = [];
    let index = 0;
    let end: () => void = () => {};
    const done = new Promise<void>((resolve) => {
      end = resolve;
    });
    return {
      done,
      push: (text) => {
        const i = index++;
        if (script.showsMs !== undefined)
          later(script.showsMs, () => {
            for (const show of shows) show(i, text);
          });
        later(synthesisMs, () => {
          if (!script.unvoiced) run.sounded.push({ at: now, text });
          for (const begin of begins) begin(i, text, !script.unvoiced);
        });
      },
      end: () => later(synthesisMs + FRAME_MS, end),
      stop: () => end(),
      onBegin: (begin) => begins.push(begin),
      onShow: (show) => shows.push(show),
    };
  };
  const talk = new Talk({
    lang: () => script.lang ?? "ko",
    openEar: async () => ear,
    answer: (_line, soFar) =>
      new Promise<Reply>((resolve) => {
        for (const part of script.stream) later(part.at, () => soFar?.(part.text));
        later(script.endsAt, () => resolve({ text: script.stream.at(-1)?.text ?? "" }));
      }),
    hearing: () => {},
    typeInstead: () => {},
    failed: () => {},
    line: (text) => {
      run.shown.push({ at: now, text });
      return now;
    },
    voice: () => null,
    voiceQueue: queue,
    ack: () => null,
    measured: (m) => run.measured.push(m),
    setState: () => {},
    hush: () => {},
    ...(script.commandsMs === undefined
      ? {}
      : {
          handsFree: () => ({
            hear: (text: string, final: boolean) =>
              new Promise<HandsFreeHeard>((resolve) => {
                if (!final) return resolve({ heard: "quiet" });
                later(script.commandsMs ?? 0, () => resolve({ heard: "eris", text }));
              }),
          }),
        }),
    ...script.deps,
  });
  talk.toggle(0);
  for (; now <= (script.until ?? 6000); now += FRAME_MS) {
    for (const d of due.splice(0)) {
      if (d.at <= now) d.run();
      else due.push(d);
    }
    talk.update(now);
    await flush();
  }
  return { ...run, last: speaksUntil - FRAME_MS, talk };
}
