// What the desk keeps for app windows and sends again after each init: messages for every app
// (the theme, the language), and messages for one app only (its person's changes, ADR 0398).
import { appOf } from "./instances";

export type SharedMessage = { type: string; [field: string]: unknown };

export class SharedMessages {
  /** For every app, by type; initMessage reads the language from it. */
  readonly all = new Map<string, SharedMessage>();
  readonly #byApp = new Map<string, Map<string, SharedMessage>>();

  /** Keep `message` for every app, or for `app`'s windows; `drop` forgets that one's instead. */
  keep(message: SharedMessage, app?: string, drop = false): void {
    if (app === undefined) {
      this.all.set(message.type, message);
      return;
    }
    const kept = this.#byApp.get(app) ?? new Map<string, SharedMessage>();
    if (drop) kept.delete(message.type);
    else kept.set(message.type, message);
    if (kept.size > 0) this.#byApp.set(app, kept);
    else this.#byApp.delete(app);
  }

  /** What window `key` gets after its init: every app's messages, then its own app's. */
  *for(key: string): Iterable<SharedMessage> {
    yield* this.all.values();
    yield* this.#byApp.get(appOf(key))?.values() ?? [];
  }
}
