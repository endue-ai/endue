// When the system tells of a changed file. A busy Mac does it seconds after the change, 20 at its
// worst, and a watch begun meanwhile hears of it as new.
import { randomUUID } from "node:crypto";
import { rmSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/** What `node:fs`'s `watch` does here; a test tells its own news. */
type Watch = (
  folder: string,
  tell: (event: string, name: string | null) => void,
) => { close(): void };

/**
 * Wait until the system has told of all that was done in `folder` so far. A file opened before that
 * looks changed to its app, which reads it again and shows it from its start.
 */
export async function newsTold(
  folder: string,
  { timeoutMs = 30_000, on = watch as Watch } = {},
): Promise<void> {
  const last = `.told-${randomUUID()}`;
  let told = false;
  const news = on(folder, (_, name) => {
    told ||= name === last;
  });
  const until = Date.now() + timeoutMs;
  try {
    while (!told) {
      if (Date.now() > until) throw new Error(`no news of ${folder} in ${timeoutMs} ms`);
      // Again each time: the watch may begin a moment after the first.
      writeFileSync(join(folder, last), String(Date.now()));
      await delay(50);
    }
  } finally {
    news.close();
    rmSync(join(folder, last), { force: true });
  }
}
