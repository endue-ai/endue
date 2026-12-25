/**
 * Commands that wait for what the app keeps. The desk hands an app a command, or a file to open
 * (`desk.files.visit`), as soon as its page greets, and a handler registered by then answers at
 * once. One that works on a list the app keeps in the store would find it empty and, when it saves,
 * write its own list over the kept one. Handlers registered through `commands` here run only
 * after `read` has read; when reading fails, the commands fail with why, and nothing is saved.
 */
import type { AppCommands } from "./commands";

export interface UntilRead<C> {
  /** The app's commands, whose handlers wait for `read`; everything else is as given. */
  commands: C;
  /**
   * Read what the app keeps with `load`, then let the commands go. Answers what `load` answered, and
   * whoever awaits it goes on before the first command does: what comes back on screen comes first.
   */
  read<T>(load: () => T | Promise<T>): Promise<T>;
}

export function untilRead<C extends Pick<AppCommands, "on">>(given: C): UntilRead<C> {
  let done = false;
  let settle: { resolve(): void; reject(why: unknown): void } | undefined;
  const reading = new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // A read that failed is said by `read`, and by each command that waited for it.
  reading.catch(() => {});
  const on: AppCommands["on"] = (name, handler) =>
    given.on(name, async (args, invocation) => {
      if (!done) await reading;
      return handler(args, invocation);
    });
  return {
    commands: { ...given, on },
    async read(load) {
      try {
        const kept = await load();
        // A turn later than this answer.
        void Promise.resolve().then(() => {
          done = true;
          settle?.resolve();
        });
        return kept;
      } catch (why) {
        settle?.reject(why);
        throw why;
      }
    },
  };
}
