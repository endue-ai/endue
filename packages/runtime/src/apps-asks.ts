/**
 * What the desk asked apps and waits on (`AppHost.request`: a `desk:command` with a call id),
 * until the app's `desk:reply`. A call is cancelled when its app stops or its frame is unloaded
 * (ADR 0070), and when the page it went to was replaced by a reload in place before it answered: the
 * new page's hello says the old one has gone with it (#142).
 */

import type { AppMessage } from "./app-messages";
import { CommandError } from "./commands";

type Reply = Extract<AppMessage, { type: "desk:reply" }>;

interface Asked {
  app: string;
  name: string;
  /** It went to a page the app's frame has since started to replace. */
  left: boolean;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

export class AppAsks {
  readonly #pending = new Map<number, Asked>();
  #next = 1;

  /** Ask `app` `name`: `post` sends the call by its number; resolves with the app's reply. */
  ask(app: string, name: string, post: (call: number) => void): Promise<unknown> {
    const call = this.#next++;
    return new Promise((resolve, reject) => {
      this.#pending.set(call, { app, name, left: false, resolve, reject });
      post(call);
    });
  }

  /** Whether the desk waits for an answer from `app`, besides one to `except`. */
  busy(app: string, except?: string): boolean {
    return [...this.#pending.values()].some((p) => p.app === app && p.name !== except);
  }

  /** `app` replied: only to a call it was asked. */
  reply(app: string, message: Reply): void {
    const pending = this.#pending.get(message.call);
    if (!pending || pending.app !== app) return;
    this.#pending.delete(message.call);
    if (message.ok) pending.resolve(message.result);
    else {
      const code = message.error?.code;
      const known = code === "cancelled" || code === "unknown_command" ? code : "failed";
      pending.reject(new CommandError(known, message.error?.message ?? "failed"));
    }
  }

  /** `app`'s frame starts to load another page: what the one on it was asked is marked so. */
  leaving(app: string): void {
    for (const pending of this.#pending.values()) if (pending.app === app) pending.left = true;
  }

  /** Cancel what `app` was asked: everything, or only what went to a page it has left. */
  cancel(app: string, why: string, only: "left" | "all" = "all"): void {
    for (const [call, pending] of this.#pending) {
      if (pending.app !== app || (only === "left" && !pending.left)) continue;
      this.#pending.delete(call);
      pending.reject(new CommandError("cancelled", why));
    }
  }
}
