// What the desk keeps for app windows and sends again after each init: messages for every app
// (the theme, the language), and messages for one app only (its person's changes, ADR 0398).
import { appOf } from "./instances";

export type SharedMessage = { type: string; [field: string]: unknown };

export class SharedMessages {
  /** For every app, by type; initMessage reads the language from it. */
  readonly all = new Map<string, SharedMessage>();
  readonly #byApp = new Map<string, Map<string, SharedMessage>>();

  /**
   * Keep `message` for every app, or for `app`'s windows; `drop` forgets that one's instead. False
   * when it is the one every app has (the theme is read again whenever the apps are listed).
   */
  keep(message: SharedMessage, app?: string, drop = false): boolean {
    if (app === undefined) {
      const same = JSON.stringify(this.all.get(message.type)) === JSON.stringify(message);
      this.all.set(message.type, message);
      return !same;
    }
    const kept = this.#byApp.get(app) ?? new Map<string, SharedMessage>();
    if (drop) kept.delete(message.type);
    else kept.set(message.type, message);
    if (kept.size > 0) this.#byApp.set(app, kept);
    else this.#byApp.delete(app);
    return true;
  }

  /** What window `key` gets after its init: every app's messages, then its own app's. */
  *for(key: string): Iterable<SharedMessage> {
    yield* this.all.values();
    yield* this.#byApp.get(appOf(key))?.values() ?? [];
  }
}
