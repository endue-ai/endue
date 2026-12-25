/**
 * Requests the person sent from away, in their messenger (ADR 0960). `Far` knows which of her tasks
 * came that way, so a question of theirs is asked in the chat and not to an empty chair
 * (`ask-approvals.ts`), and what her island shows of it at home: where the request came from, that
 * she asked there, and what came of it, each for a moment, in place of her turn. Between them the
 * island says what she does as for any task of hers (`island-work.ts`). Pure but for the timer it is
 * given.
 */
import type { PermApprovalData } from "@endue-ai/bridge";
import type { DeskState, Store } from "../shell/state";
import type { HudSubtitles } from "./hud-subtitles";
import type { HudFact, HudRing } from "./hud-view";
import type { ErisTask } from "./tasks";

/** Where a request came from shows this long before what she does does. */
export const ARRIVED_MS = 1500;
/** What came of it stays this long. */
export const ENDED_MS = 4000;

/** What her island says of a request from away, of what a friend's Eris says, or of a call she
 * makes (ADR 0966). */
export interface FarView {
  ring: Extract<HudRing, "working" | "speaking" | "asking" | "done" | "problem">;
  /** In place of the ring's word. */
  state?: string;
  line: string;
  /** What two Erises say to each other, two lines at most (ADR 0963). */
  subtitles?: HudSubtitles;
  /** What came of a call: each thing by name and value. */
  facts?: HudFact[];
  /** What a press on a fact with `open` does, once the desk is there. */
  open?(): void;
  /** Her seat on the desk says it too: the person asked for it here, or is asked about it here. */
  desk?: true;
}

/** How a line from away goes to her. */
export interface FarHow {
  /** The screen is locked or asleep: what needs the pointer or the keyboard has to wait. */
  locked?: boolean;
  /** Its task began, by its key (`tasks.ts`). */
  began?(key: number): void;
}

/** What she says back to a line from away. */
export interface FarReply {
  text: string;
  /** Her turn could not finish: `text` is her sentence about it. */
  failed?: boolean;
}

interface Clock {
  now(): number;
  after(ms: number, callback: () => void): () => void;
}

type Work = Pick<DeskState, "erisTasks" | "helpers">;

export class Far {
  readonly #heads = new Set<number>();
  #view: FarView | undefined;
  #off: (() => void) | undefined;
  readonly #listeners = new Set<() => void>();

  /** The task `key` is a request from away. */
  begin(key: number): void {
    this.#heads.add(key);
  }

  /** Whether `task` is one, or part of one: she split it, or it follows it in its line. */
  has(task: Pick<ErisTask, "key" | "splitBy" | "part">): boolean {
    const { key, splitBy, part } = task;
    return [key, splitBy, part?.of].some((k) => k !== undefined && this.#heads.has(k));
  }

  /** Whether a held call belongs to one: her own in its turn, or an agent's she handed it to. */
  holds(data: Pick<PermApprovalData, "caller" | "turn" | "task">, s: Work): boolean {
    const mine = s.erisTasks.filter((t) => this.has(t));
    const turn = data.turn ?? data.task;
    if (turn !== undefined && mine.some((t) => t.turnId === turn)) return true;
    const batches = new Set(mine.flatMap((t) => t.batches ?? []));
    return s.helpers.some((h) => batches.has(h.batch) && `agent:${h.agent}` === data.caller);
  }

  /** Show `view` on her island for `ms` of `clock`, in place of what it showed. */
  show(view: FarView, ms: number, clock: Clock): void {
    this.#off?.();
    this.#view = view;
    this.#off = clock.after(ms, () => this.clear());
    this.#told();
  }

  /** Nothing of it shows any more: its time ran out, or the person closed the island. */
  clear(): void {
    this.#off?.();
    this.#off = undefined;
    if (!this.#view) return;
    this.#view = undefined;
    this.#told();
  }

  view(): FarView | undefined {
    return this.#view;
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #told(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

const kept = new WeakMap<Store, Far>();

/** The requests from away on the desk with `store`. */
export function farFor(store: Store): Far {
  let far = kept.get(store);
  if (!far) {
    far = new Far();
    kept.set(store, far);
  }
  return far;
}
