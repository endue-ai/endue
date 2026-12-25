// A computer has one clipboard, and more than one desk under test: this run's, side by side, and
// another run's. The spec files that write it wait for each other here. A turn is a port of the
// computer's own address: the system gives it to one process at a time, and takes it back when that
// process ends in any way, so no turn is left taken.
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

/** The port that is each turn. */
export const TURNS = { clipboard: 18786 };

/**
 * Wait until nobody else has the turn at `port`, and take it: the answer gives it back. Throws when
 * it is not free within `timeoutMs`, longer than any two spec files take.
 */
export async function takeTurn(
  port: number,
  { timeoutMs = 10 * 60_000, everyMs = 250 } = {},
): Promise<() => Promise<void>> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const server = createServer((socket) => socket.destroy());
    const taken = await new Promise<boolean>((done, fail) => {
      server.once("error", (error: NodeJS.ErrnoException) =>
        error.code === "EADDRINUSE" ? done(false) : fail(error),
      );
      server.listen(port, "127.0.0.1", () => done(true));
    });
    if (taken) return () => new Promise((done) => server.close(() => done()));
    if (Date.now() >= until) throw new Error(`the turn at port ${port} was not free in time`);
    await delay(everyMs);
  }
}
