import type { ErrorPanel } from "../../failure";
import type { Lang } from "../../shell/copy";
import { unchanged, unread } from "../endue/failures";

/** What a panel's requests are at, and what the last one ran into. */
export interface Progress {
  busy: boolean;
  writing: boolean;
  trouble?: ErrorPanel | undefined;
}

/** A command can start its follow-up read before it settles. Only the latest request redraws. */
export function projectRequests(
  lang: () => Lang,
  live: () => boolean,
  draw: () => void,
  denied: () => void,
) {
  let generation = 0;
  const progress: Progress = { busy: false, writing: false };
  async function run<T>(fetch: () => Promise<T>, apply: (value: T) => void, write = false) {
    if (!live() || progress.busy) return;
    const current = ++generation;
    progress.busy = true;
    progress.writing = write;
    delete progress.trouble;
    draw();
    try {
      const value = await fetch();
      if (!live()) return;
      progress.busy = false;
      progress.writing = false;
      apply(value);
    } catch (e) {
      if (!live()) return;
      progress.trouble = write
        ? unchanged(lang(), e)
        : unread(lang(), e, () => void run(fetch, apply));
      const code = e && typeof e === "object" && "code" in e ? e.code : "";
      if (code === "signed_out" || code === "forbidden") denied();
    } finally {
      if (live() && current === generation) {
        progress.busy = false;
        progress.writing = false;
        draw();
      }
    }
  }
  return { progress, run };
}
