/**
 * Hey Eris on a desk with a wake engine (ADR 0503). While the rail's switch is on, the screen is
 * unlocked, the mode lets her listen for her name (`eris.scope.mic` is `wake-word`) and her spoken
 * turn is at rest, the runtime holds one wake capture: the core's engine alone hears it, so nothing
 * said before her name reaches the runtime. Her name starts a spoken turn whose ear is that same
 * capture (`take`), so the words right after her name are heard; once the turn is over the next
 * wake capture opens. A name never learned is learned first (`wake-learn.ts`). Without a microphone
 * it stops trying until the switch is turned off and on again.
 */
import { spokenLanguage } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import { captureEar } from "./ear-capture";
import type { Ear, TalkLang } from "./talk";

export type MicScope = "wake-word" | "off" | "push";

export interface HeyDeps {
  /** The rail's switch, `desk.eris.hey`. */
  on(): boolean;
  /** Her spoken turn is off: no turn holds the microphone. */
  resting(): boolean;
  /** The active mode's `eris.scope.mic`. */
  mic(): MicScope;
  lang(): TalkLang;
  capture: NonNullable<ShellBridge["audio"]["capture"]>;
  /** Her name was heard: start a spoken turn, whose ear `take` hands over. */
  turn(): void;
  /** Learn her name; true once it is. */
  learn(): Promise<boolean>;
}

export class Hey {
  readonly #deps: HeyDeps;
  #locked = false;
  /** The wake capture open now, waiting for her name. */
  #waiting: Ear | undefined;
  /** The ear her name opened, until the turn takes it. */
  #woken: Ear | undefined;
  #opening = false;
  #learning = false;
  /** No microphone, or her name could not be learned: nothing more until the switch goes off. */
  #gaveUp = false;
  #disposed = false;

  constructor(deps: HeyDeps) {
    this.#deps = deps;
  }

  /** The screen locked or unlocked. */
  setLocked(locked: boolean): void {
    this.#locked = locked;
  }

  /** Open or close the wake capture as things are now. */
  sync(): void {
    if (!this.#deps.on()) this.#gaveUp = false;
    const want =
      !this.#disposed &&
      !this.#gaveUp &&
      !this.#learning &&
      !this.#locked &&
      this.#woken === undefined &&
      this.#deps.on() &&
      this.#deps.mic() === "wake-word" &&
      this.#deps.resting();
    if (!want) {
      const waiting = this.#waiting;
      this.#waiting = undefined;
      void waiting?.close();
      return;
    }
    if (this.#waiting || this.#opening) return;
    this.#open();
  }

  /** The ear her name opened, once. */
  take(): Ear | undefined {
    const ear = this.#woken;
    this.#woken = undefined;
    return ear;
  }

  dispose(): void {
    this.#disposed = true;
    this.sync();
    void this.take()?.close();
  }

  #open(): void {
    this.#opening = true;
    let ear: Ear | undefined;
    const onWake = () => {
      if (!ear || this.#waiting !== ear) return;
      this.#waiting = undefined;
      this.#woken = ear;
      this.#deps.turn();
    };
    void captureEar(this.#deps.capture, spokenLanguage(this.#deps.lang()), { onWake }).then(
      (got) => {
        this.#opening = false;
        if (got === "unlearned") {
          this.#learning = true;
          void this.#deps.learn().then(
            (learned) => this.#learned(learned),
            () => this.#learned(false),
          );
          return;
        }
        if (typeof got !== "object" || got === null) {
          this.#gaveUp = true;
          return;
        }
        ear = got;
        this.#waiting = got;
        // Things may have changed while it opened.
        this.sync();
      },
    );
  }

  #learned(learned: boolean): void {
    this.#learning = false;
    if (!learned) this.#gaveUp = true;
    this.sync();
  }
}

/** How often the conditions are looked at again while the switch is on. */
const EVERY_MS = 400;

/** Hey Eris for the desk's page: the controller, the lock it follows, and its timer. */
export function mountHey(deps: HeyDeps, screen: ShellBridge["screen"]): Hey & { stop(): void } {
  const hey = new Hey(deps);
  const unlock = screen?.locked((locked) => {
    hey.setLocked(locked);
    hey.sync();
  });
  const timer = setInterval(() => hey.sync(), EVERY_MS);
  // Once the figure that mounts it is whole.
  setTimeout(() => hey.sync(), 0);
  return Object.assign(hey, {
    stop() {
      clearInterval(timer);
      unlock?.();
      hey.dispose();
    },
  });
}
