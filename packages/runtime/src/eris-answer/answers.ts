/**
 * Her recent answers, as the desk keeps them (ADR 0875): the last ones in the order they came, the
 * one her answer place shows, the ones set out in windows of their own (three at most: a fourth
 * sends the oldest back), and what the person did in each (a box ticked, a step on, a choice, an
 * x position picked on a chart). An answer is the same one wherever it shows, so what the person
 * did in it stays. No DOM.
 */
import type { Block } from "./blocks";

/** How many answers stay, and how many can be out in windows of their own. */
export const KEEP = 8;
export const OUT = 3;

export type Tier = "words" | "template" | "blocks";
/** The x position picked on a chart: where it stands from 0, and its values in words. */
export type Picked = { at: number; words: string };
/** What the person did in an answer, by part: `3` is the fourth part, `2.1.0` inside a tab. */
export type Did = Record<string, number | string | boolean[] | Picked>;

export interface Answer {
  readonly id: string;
  title: string;
  blocks: Block[];
  tier: Tier;
  /** The turn it answers, when it came in one. */
  turn?: number;
  did: Did;
  /** Once the person acts in it, it stays open until they fold it. */
  touched: boolean;
  seconds: number;
}

export type Change = "added" | "updated" | "moved" | "did" | "removed";

export class Answers {
  readonly list: Answer[] = [];
  /** The answers out in windows of their own, the oldest first. */
  readonly out: string[] = [];
  current: string | null = null;
  open = false;
  #next = 1;
  #listeners = new Set<(change: Change, id: string | null) => void>();

  onChange(listener: (change: Change, id: string | null) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(change: Change, id: string | null) {
    for (const listener of this.#listeners) listener(change, id);
  }

  get(id: string | null): Answer | undefined {
    return id ? this.list.find((a) => a.id === id) : undefined;
  }

  isOut = (id: string) => this.out.includes(id);

  /** A new answer, shown in her place; the oldest past KEEP goes, from a window too. */
  add(answer: Omit<Answer, "id" | "did" | "touched">): Answer {
    const made: Answer = { ...answer, id: `a${this.#next++}`, did: {}, touched: false };
    this.list.push(made);
    while (this.list.length > KEEP) {
      const [gone] = this.list.splice(0, 1);
      if (gone) this.#drop(gone.id);
    }
    this.current = made.id;
    this.open = true;
    this.#emit("added", made.id);
    return made;
  }

  /** New parts for an answer still coming (her words as she says them). */
  update(id: string, change: Partial<Pick<Answer, "blocks" | "title" | "tier" | "seconds">>) {
    const answer = this.get(id);
    if (!answer) return;
    Object.assign(answer, change);
    this.#emit("updated", id);
  }

  /**
   * An answer changed in place (`patch.ts`): its parts, and what the person did in those that
   * stay. The record of what they did is the same one, so the parts drawn from it still read it.
   */
  patch(id: string, blocks: Block[], did: Did, title?: string) {
    const answer = this.get(id);
    if (!answer) return;
    answer.blocks = blocks;
    for (const key of Object.keys(answer.did)) delete answer.did[key];
    Object.assign(answer.did, did);
    if (title) answer.title = title;
    // Parts she composed, whatever it was laid out from before.
    if (answer.tier === "words") answer.tier = "blocks";
    this.#emit("updated", id);
  }

  remove(id: string) {
    const at = this.list.findIndex((a) => a.id === id);
    if (at < 0) return;
    this.list.splice(at, 1);
    this.#drop(id);
    if (this.current === null) this.open = false;
    this.#emit("removed", id);
  }

  #drop(id: string) {
    const out = this.out.indexOf(id);
    if (out >= 0) this.out.splice(out, 1);
    if (this.current === id) this.current = this.#nearest(this.list.length - 1);
  }

  /** The answer nearest `from` (an index) that is in the place, looking back first. */
  #nearest(from: number): string | null {
    for (let d = 0; d < this.list.length; d++) {
      for (const i of [from - d, from + d]) {
        const a = this.list[i];
        if (a && !this.isOut(a.id)) return a.id;
      }
    }
    return null;
  }

  /** The place shows `id`, opened. One out in a window stays there. */
  show(id: string) {
    if (!this.get(id) || this.isOut(id)) return;
    this.current = id;
    this.open = true;
    this.#emit("moved", id);
  }

  /** The place shows the answer `delta` along that is not out; false at either end. */
  go(delta: -1 | 1): boolean {
    const from = this.list.findIndex((a) => a.id === this.current);
    for (let i = from + delta; i >= 0 && i < this.list.length; i += delta) {
      const a = this.list[i];
      if (a && !this.isOut(a.id)) {
        this.show(a.id);
        return true;
      }
    }
    return false;
  }

  fold() {
    if (!this.open) return;
    this.open = false;
    this.#emit("moved", this.current);
  }

  /** Out to a window of its own; past OUT the oldest comes back, shown in the place. */
  pop(id: string): string | undefined {
    if (!this.get(id) || this.isOut(id)) return undefined;
    this.out.push(id);
    const back = this.out.length > OUT ? this.out.shift() : undefined;
    if (back) this.current = back;
    else if (this.current === id) {
      const at = this.list.findIndex((a) => a.id === id);
      this.current = this.#nearest(at);
      if (this.current === null) this.open = false;
    }
    this.#emit("moved", id);
    return back;
  }

  /** Back from its window to the place, shown there. */
  back(id: string) {
    const at = this.out.indexOf(id);
    if (at < 0) return;
    this.out.splice(at, 1);
    this.show(id);
  }

  /** Its window closed: it stays in the list, out of sight. */
  closeOut(id: string) {
    const at = this.out.indexOf(id);
    if (at < 0) return;
    this.out.splice(at, 1);
    if (this.current === null) this.current = id;
    this.#emit("moved", id);
  }

  /** The person did something in an answer: it stays open from now on. Null takes it back. */
  did(id: string, part: string, value: Did[string] | null) {
    const answer = this.get(id);
    if (!answer) return;
    if (value === null) delete answer.did[part];
    else answer.did[part] = value;
    answer.touched = true;
    this.#emit("did", id);
  }

  /** Where `id` stands among the answers, from 1. */
  position(id: string): number {
    return this.list.findIndex((a) => a.id === id) + 1;
  }
}
