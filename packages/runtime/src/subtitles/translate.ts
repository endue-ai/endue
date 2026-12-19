/**
 * Live subtitles' translation (ADR 0832): each line that ended goes to the desk's brain with
 * brain.ask, the recognised words only, never audio, with the two lines before it for context.
 * One request is in flight at a time; the lines that came meanwhile go together in the next, at
 * most `BATCH`. The answer is the tool's arguments (`createAsker`), read only where they match;
 * a line the brain gave nothing for, or a request that failed, shows as it was heard.
 */
import type { Language } from "@endue-ai/bridge";
import type { AskRequest, AskTool, Answer } from "../propose/asker";

/** The most lines one request carries. */
export const BATCH = 4;
/** The lines before, translated, that go with a request for context. */
export const CONTEXT = 2;
/** The longest line sent. */
const MAX_LINE = 500;

const NAMES: Record<Language, string> = {
  ko: "Korean",
  en: "English",
  ja: "Japanese",
  zh: "Simplified Chinese",
  fr: "French",
  de: "German",
};

export const SUBTITLE_TOOL: AskTool = {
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
          properties: {
            n: { type: "integer", minimum: 0 },
            text: { type: "string", maxLength: 1000 },
          },
          required: ["n", "text"],
          additionalProperties: false,
        },
      },
    },
    required: ["lines"],
    additionalProperties: false,
  },
};

export interface TranslateDeps {
  ask(request: AskRequest): Promise<Answer>;
  from(): Language;
  to(): Language;
}

/** A line to translate: its number and its words as heard. */
export interface Heard {
  n: number;
  heard: string;
}

/** The prompt for `lines` from `from` into `to`, after the lines `before` (in `to`). */
export function promptOf(
  lines: readonly Heard[],
  before: readonly string[],
  from: Language,
  to: Language,
): string {
  const context = before.length
    ? `The lines just before, already in ${NAMES[to]}, for context only:\n${before.join("\n")}\n\n`
    : "";
  const numbered = lines.map((l) => `${l.n}: ${l.heard.slice(0, MAX_LINE)}`).join("\n");
  return [
    `Live subtitles of a call or video for one person. Translate each numbered line from ${NAMES[from]} into ${NAMES[to]}.`,
    "Keep the meaning, names and numbers; keep a question a question; add nothing, explain nothing. The words were recognised from speech and may hold mistakes: translate what was most likely said.",
    "",
    `${context}Lines:\n${numbered}`,
  ].join("\n");
}

/** The translation of each line `value` gives, by number, for the lines asked only. */
export function readTranslations(value: unknown, asked: readonly Heard[]): Map<number, string> {
  const out = new Map<number, string>();
  const lines = (value as { lines?: unknown } | undefined)?.lines;
  if (!Array.isArray(lines)) return out;
  const wanted = new Set(asked.map((l) => l.n));
  for (const item of lines) {
    const { n, text } = (item ?? {}) as { n?: unknown; text?: unknown };
    if (typeof n !== "number" || !wanted.has(n) || typeof text !== "string") continue;
    const words = text.trim();
    if (words) out.set(n, words);
  }
  return out;
}

export class Translator {
  readonly #deps: TranslateDeps;
  readonly #done: (n: number, text: string | undefined) => void;
  #queue: Heard[] = [];
  #before: string[] = [];
  #flying = false;
  #stopped = false;
  #idle: (() => void)[] = [];

  /** `done` hears each line's translation, or undefined where none came. */
  constructor(deps: TranslateDeps, done: (n: number, text: string | undefined) => void) {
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
    let got = new Map<number, string>();
    try {
      const prompt = promptOf(lines, this.#before, this.#deps.from(), this.#deps.to());
      const answer = await this.#deps.ask({ prompt: () => prompt, tool: SUBTITLE_TOOL });
      got = readTranslations(answer.value, lines);
    } catch {
      // Shown as heard: the subtitles go on with the next line.
    }
    this.#flying = false;
    for (const line of lines) {
      const text = got.get(line.n);
      this.#done(line.n, text);
      if (text) this.#before = [...this.#before, text].slice(-CONTEXT);
    }
    if (this.#queue.length > 0 && !this.#stopped) void this.#send();
    else this.#settle();
  }
}
