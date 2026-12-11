/**
 * What waits on the person (ADR 0502): a routine's call held for them, a helper's run that needs
 * their input, and a routine run that failed. The held calls and failed runs are kept here, one
 * list per desk; the helpers that need input are read from the desk's state. Eris shows how many
 * in her heads-up pose (`label.ts`), and summoning her lists them first (`summon.ts`): a failed run,
 * once listed, has been seen; a held call waits until it is answered or lapses.
 */
import type { Language } from "@endue-ai/bridge";
import type { DeskState, Store } from "../shell/state";
import { erisText } from "./copy";

export type WaitKind = "held" | "input" | "failed";

export interface Waiting {
  /** `held:<heldId>`, `input:<helper id>` or `failed:<runId>`. */
  id: string;
  kind: WaitKind;
  /** The routine's or the helper's name. */
  name: string;
  /** A held call: the command's title. */
  title?: string;
}

export class WaitingList {
  #items: Waiting[] = [];
  readonly #listeners = new Set<() => void>();

  items(): Waiting[] {
    return [...this.#items];
  }

  has(id: string): boolean {
    return this.#items.some((w) => w.id === id);
  }

  /** Add an item, or replace the one with its id. */
  add(item: Waiting): void {
    this.#items = [...this.#items.filter((w) => w.id !== item.id), item];
    this.#changed();
  }

  remove(id: string): void {
    if (!this.has(id)) return;
    this.#items = this.#items.filter((w) => w.id !== id);
    this.#changed();
  }

  /** The person has seen the list: the failed runs on it stop waiting. */
  seen(): void {
    if (!this.#items.some((w) => w.kind === "failed")) return;
    this.#items = this.#items.filter((w) => w.kind !== "failed");
    this.#changed();
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

const lists = new WeakMap<Store, WaitingList>();

/** The desk's list of what waits, by its store. */
export function waitingFor(store: Store): WaitingList {
  let list = lists.get(store);
  if (!list) {
    list = new WaitingList();
    lists.set(store, list);
  }
  return list;
}

/** Every item that waits now: the list's, then the helpers that need input. */
export function waitingNow(store: Store): Waiting[] {
  return [...waitingFor(store).items(), ...needsInput(store.get())];
}

/** The helpers whose run needs the person's input. */
export const needsInput = (s: DeskState): Waiting[] =>
  s.helpers
    .filter((h) => h.state === "needs_input")
    .map((h) => ({ id: `input:${h.id}`, kind: "input", name: h.name }));

/** One item in words. */
export function waitingText(lang: Language, w: Waiting): string {
  if (w.kind === "held")
    return erisText(lang, "waits.held", { name: w.name, title: w.title ?? "" });
  return erisText(lang, w.kind === "input" ? "waits.input" : "waits.failed", { name: w.name });
}

/** How many wait, in words. */
export const waitingCount = (lang: Language, count: number): string =>
  erisText(lang, "waits.count", { count });

/** The whole list in one line: how many, then each. */
export const waitingLine = (lang: Language, items: readonly Waiting[]): string =>
  erisText(lang, "waits.list", {
    waiting: waitingCount(lang, items.length),
    items: items.map((w) => waitingText(lang, w)).join("; "),
  });
