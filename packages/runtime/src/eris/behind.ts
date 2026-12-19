/**
 * Eris working behind the person (ADR 0824). The core tells the runtime alone when her act reached
 * an app that is not in front (`computer.behind`), with a picture of that window while it is
 * covered; `computer.activity` says when her acts are in front again or stopped. `Behind` keeps
 * what her HUD shows of it: the app, and the last picture while the window stays covered, for
 * `STALE_MS` after her last act there. A spoken turn whose work went behind says its answer when the
 * person pauses typing (`afterTyping`), at most `PAUSE_MOST_MS` later, so her voice does not cut into
 * what they write.
 */
import type { BridgeClient, BridgeEvent } from "@endue-ai/bridge";
import type { Attention } from "../attention/state";
import type { TalkDeps } from "./talk-types";

/** Her work behind shows this long after her last act there. */
export const STALE_MS = 15_000;
/** Her answer waits at most this long for the person to pause typing. */
export const PAUSE_MOST_MS = 60_000;
/** Whose acts the HUD follows. */
const ERIS = "eris";

/** What her HUD shows of her work behind: the app, and a picture of its window while covered. */
export interface BehindView {
  app: string;
  picture?: string;
}

interface Clock {
  now(): number;
  after(ms: number, callback: () => void): () => void;
}

export class Behind {
  #app: string | undefined;
  #picture: string | undefined;
  #at = Number.NEGATIVE_INFINITY;
  readonly #listeners = new Set<() => void>();

  /** What `event` from the core says of her work behind, at `now`; true when the view changed. */
  heard(event: BridgeEvent, now: number): boolean {
    if (event.event === "computer.behind") {
      const { agent, app, covered, picture } = event.data;
      if (agent !== ERIS) return false;
      this.#app = app;
      if (!covered) this.#picture = undefined;
      else if (picture) this.#picture = `data:image/png;base64,${picture}`;
      this.#at = now;
      this.#changed();
      return true;
    }
    if (event.event !== "computer.activity") return false;
    const { agent, state, behind } = event.data;
    const front = agent === ERIS && state === "acting" && behind !== true;
    if ((state === "stopped" || front) && this.#app !== undefined) {
      this.#app = undefined;
      this.#picture = undefined;
      this.#changed();
      return true;
    }
    return false;
  }

  /** What shows at `now`, while her last act behind is newer than `STALE_MS`. */
  view(now: number): BehindView | undefined {
    if (this.#app === undefined || now - this.#at > STALE_MS) return undefined;
    return { app: this.#app, ...(this.#picture ? { picture: this.#picture } : {}) };
  }

  /** Whether an act of hers went behind at or after `at`. */
  since(at: number): boolean {
    return this.#at >= at;
  }

  watch(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }
}

const behinds = new WeakMap<object, Behind>();
/** Her work behind on the desk with `store`, whichever part mounts first. */
export function behindFor(store: object): Behind {
  const known = behinds.get(store);
  if (known) return known;
  const behind = new Behind();
  behinds.set(store, behind);
  return behind;
}

/** Feed `behind` from the core's events. */
export function mountBehind(
  store: object,
  core: Pick<BridgeClient, "onEvent">,
  clock: Pick<Clock, "now">,
): () => void {
  const behind = behindFor(store);
  return core.onEvent((event) => void behind.heard(event, clock.now()));
}

/**
 * Resolve once the person is not typing, at once when they are not or `worked` is false, at most
 * `most` ms after.
 */
export function afterTyping(
  worked: boolean,
  attention: Pick<Attention, "holds" | "watch"> | undefined,
  clock: Clock,
  most = PAUSE_MOST_MS,
): Promise<void> {
  if (!worked || !attention?.holds("typing")) return Promise.resolve();
  return new Promise((resolve) => {
    const offs: Array<() => void> = [];
    const done = () => {
      for (const off of offs.splice(0)) off();
      resolve();
    };
    offs.push(attention.watch((state) => !state.active.includes("typing") && done()));
    offs.push(clock.after(most, done));
  });
}

/** `deps` whose answer, after a turn whose work went behind, waits for the person's pause. */
export function pausing(
  deps: TalkDeps,
  store: object,
  attention: Attention | undefined,
  clock: Clock,
): TalkDeps {
  return {
    ...deps,
    answer: async (line, soFar, voice) => {
      const start = clock.now();
      const reply = await deps.answer(line, soFar, voice);
      await afterTyping(behindFor(store).since(start), attention, clock);
      return reply;
    },
  };
}
