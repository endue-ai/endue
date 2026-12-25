/**
 * Live subtitles' translation (ADR 0850): each line that ended goes to the desk's brain with
 * brain.ask, the recognised words only, never audio, with the two lines before it for context.
 * One request is in flight at a time; the lines that came meanwhile go together in the next, at
 * most `BATCH`. The answer is the tool's arguments (`createAsker`), read only where they match;
 * a line the brain gave nothing for, or a request that failed, shows as it was heard. A line of the
 * person's own carries back what it promises in the same answer (`promises.ts`, ADR 0951), so
 * hearing a promise costs no second request.
 */
import type { Language } from "@endue-ai/bridge";
import type { Answer, AskRequest, AskTool } from "../propose/asker";
import {
  BEFORE,
  type CallPromise,
  PROMISE_SCHEMA,
  type PromiseContext,
  promiseOf,
  promiseRules,
} from "./promises";

/** The most lines one request carries. */
export const BATCH = 4;
/** The lines before, translated, that go with a request for context. */
export const CONTEXT = 2;
/** The longest line sent. */
const MAX_LINE = 500;

/** The languages as a prompt names them. */
export const NAMES: Record<Language, string> = {
  ko: "Korean",
  en: "English",
  ja: "Japanese",
  zh: "Simplified Chinese",
  fr: "French",
  de: "German",
};

const LINE = {
  n: { type: "integer", minimum: 0 },
  text: { type: "string", maxLength: 1000 },
} as const;

const toolOf = (line: Record<string, unknown>): AskTool => ({
  name: "subtitles",
  description: "Give each numbered line of the call in the target language, one entry per line.",
  schema: {
    type: "object",
    properties: {
      lines: {
        type: "array",
        maxItems: BATCH,
        items: {
          type: "object",
          properties: line,
          required: ["n", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["lines"],
    additionalProperties: false,
  },
});

export const SUBTITLE_TOOL: AskTool = toolOf(LINE);
/** The same with what the person's own line promises. */
export const PROMISING_TOOL: AskTool = toolOf({ ...LINE, promise: PROMISE_SCHEMA });

export interface TranslateDeps {
  ask(request: AskRequest): Promise<Answer>;
  from(): Language;
  to(): Language;
  /** What it takes to hear the person's promises; none where they are not listened for. */
  promises?(): PromiseContext | undefined;
}

/** A line to translate: its number and its words as heard, the person's own or not. */
export interface Heard {
  n: number;
  heard: string;
  mine?: boolean;
}

/** What came back for a line: its translation, and what it promises. */
export interface Translated {
  text: string;
  promise?: CallPromise;
}

/**
 * The prompt for `lines` from `from` into `to`, after the lines `before` (in `to`); with `promises`,
 * the person's own lines are marked and asked for what they promise.
 */
export function promptOf(
  lines: readonly Heard[],
  before: readonly string[],
  from: Language,
  to: Language,
  promises?: PromiseContext,
): string {
  const asks = promises !== undefined && lines.some((l) => l.mine);
  const context = before.length
    ? `The lines just before, already in ${NAMES[to]}, for context only:\n${before.join("\n")}\n\n`
    : "";
  const numbered = lines
    .map((l) => `${l.n}: ${asks && l.mine ? "(me) " : ""}${l.heard.slice(0, MAX_LINE)}`)
    .join("\n");
  return [
    `Live subtitles of a call or video for one person. Translate each numbered line from ${NAMES[from]} into ${NAMES[to]}.`,
    "Keep the meaning, names and numbers; keep a question a question; add nothing, explain nothing. The words were recognised from speech and may hold mistakes: translate what was most likely said.",
    ...(asks ? [promiseRules(promises, NAMES[to])] : []),
    "",
    `${context}Lines:\n${numbered}`,
  ].join("\n");
}

/** What `value` gives for each line, by number, for the lines asked only; a promise only of mine. */
export function readTranslations(value: unknown, asked: readonly Heard[]): Map<number, Translated> {
  const out = new Map<number, Translated>();
  const lines = (value as { lines?: unknown } | undefined)?.lines;
  if (!Array.isArray(lines)) return out;
  const wanted = new Map(asked.map((l) => [l.n, l]));
  for (const item of lines) {
    const { n, text, promise } = (item ?? {}) as Record<string, unknown>;
    const line = typeof n === "number" ? wanted.get(n) : undefined;
    if (!line || typeof text !== "string") continue;
    const words = text.replace(/^\(me\)\s*/u, "").trim();
    const made = line.mine ? promiseOf(promise) : undefined;
    if (words) out.set(line.n, { text: words, ...(made ? { promise: made } : {}) });
  }
  return out;
}

export class Translator {
  readonly #deps: TranslateDeps;
  readonly #done: (n: number, text: string | undefined, promise?: CallPromise) => void;
  #queue: Heard[] = [];
  #before: string[] = [];
  #flying = false;
  #stopped = false;
  #idle: (() => void)[] = [];

  /** `done` hears each line's translation, or undefined where none came, and what it promises. */
  constructor(
    deps: TranslateDeps,
    done: (n: number, text: string | undefined, promise?: CallPromise) => void,
  ) {
    this.#deps = deps;
    this.#done = done;
  }

  add(line: Heard): void {
    if (this.#stopped) return;
    this.#queue.push(line);
    if (!this.#flying) void this.#send();
  }

  /** Lines waiting or in flight. */
  waiting(): number {
    return this.#queue.length + (this.#flying ? 1 : 0);
  }

  /** Resolves once no line waits or is in flight. */
  idle(): Promise<void> {
    if (this.waiting() === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  /** No more requests; one in flight still ends. */
  stop(): void {
    this.#stopped = true;
    this.#queue = [];
    if (!this.#flying) this.#settle();
  }

  #settle(): void {
    for (const resolve of this.#idle.splice(0)) resolve();
  }

  async #send(): Promise<void> {
    const lines = this.#queue.splice(0, BATCH);
    if (lines.length === 0 || this.#stopped) {
      this.#settle();
      return;
    }
    this.#flying = true;
    let got = new Map<number, Translated>();
    try {
      const promises = lines.some((l) => l.mine) ? this.#deps.promises?.() : undefined;
      const before = this.#before.slice(promises ? -BEFORE : -CONTEXT);
      const prompt = promptOf(lines, before, this.#deps.from(), this.#deps.to(), promises);
      const tool = promises ? PROMISING_TOOL : SUBTITLE_TOOL;
      const answer = await this.#deps.ask({ prompt: () => prompt, tool });
      got = readTranslations(answer.value, lines);
    } catch {
      // Shown as heard: the subtitles go on with the next line.
    }
    this.#flying = false;
    for (const line of lines) {
      const { text, promise } = got.get(line.n) ?? {};
      this.#done(line.n, text, promise);
      if (text) this.#before = [...this.#before, line.mine ? `(me) ${text}` : text].slice(-BEFORE);
    }
    if (this.#queue.length > 0 && !this.#stopped) void this.#send();
    else this.#settle();
  }
}
