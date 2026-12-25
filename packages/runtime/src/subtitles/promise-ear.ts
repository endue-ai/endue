/**
 * The ear for what the person promises in a call (ADR 0951), between the session and the brain. In
 * a call that is translated a promise comes with the line's translation; here it is asked for on
 * its own, and only of a line that has a word promises are made with. The others' voice heard again
 * by the microphone, from the speakers, is told apart and says nothing for the person.
 */
import type { Language } from "@endue-ai/bridge";
import type { Answer, AskRequest } from "../propose/asker";
import {
  BEFORE,
  type CallPromise,
  isNoted,
  isTheirs,
  MAX_PROMISES,
  mayPromise,
  PROMISE_TOOL,
  type PromiseContext,
  promiseOf,
  promisePrompt,
} from "./promises";
import { NAMES } from "./translate";

/** How many of the others' latest lines an echo is looked for in. */
const THEIRS = 4;

export interface EarDeps {
  ask(request: AskRequest): Promise<Answer>;
  lang(): Language;
  /** Now, the zone and the promises heard so far. */
  context(): PromiseContext;
  /** The person promised this. */
  promised(promise: CallPromise): void;
}

export class PromiseEar {
  readonly #deps: EarDeps;
  /** The others' latest lines, by number, words so far included. */
  readonly #theirs = new Map<number, string>();
  #asking = 0;
  #idle: (() => void)[] = [];

  constructor(deps: EarDeps) {
    this.#deps = deps;
  }

  /** Line `n` of the others', as it stands. */
  theirs(n: number, text: string): void {
    this.#theirs.set(n, text);
    for (const old of [...this.#theirs.keys()].slice(0, -THEIRS)) this.#theirs.delete(old);
  }

  /** Whether the microphone's `line` is the others' voice, not the person's. */
  echoed(line: string): boolean {
    return isTheirs(line, [...this.#theirs.values()]);
  }

  /** The person's own `line` ended, in a call nobody translates; `before`, the lines before it. */
  heard(line: string, before: readonly string[]): void {
    const { ask, lang, context } = this.#deps;
    if (!mayPromise(line, lang())) return;
    const prompt = promisePrompt(line, before.slice(-BEFORE), context(), NAMES[lang()]);
    this.#asking += 1;
    void ask({ prompt: () => prompt, tool: PROMISE_TOOL })
      .then(
        ({ value }) => this.take(promiseOf(value?.promise)),
        // Nobody to ask: the call's summary still lists what was agreed.
        () => {},
      )
      .finally(() => {
        this.#asking -= 1;
        if (this.#asking === 0) for (const done of this.#idle.splice(0)) done();
      });
  }

  /** A promise the brain read: told once, and no more than a call can prepare. */
  take(promise: CallPromise | undefined): void {
    if (!promise) return;
    const { noted } = this.#deps.context();
    if (noted.length >= MAX_PROMISES || isNoted(promise, noted)) return;
    this.#deps.promised(promise);
  }

  /** Resolves once no line is being read. */
  idle(): Promise<void> {
    if (this.#asking === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }
}
