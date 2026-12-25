// Her threads that leave the desk through the shell (ADR 0790): the page sends the threads that go
// to a window popped out of the desk or to another app's window, and where she is on the page, as
// the shell's `eris_threads`, which only this page may use; the shell draws them on over other apps
// and sends back where it found each window, from the page, as its event.
import type { OutsideEnd, OutsideHost } from "@endue-ai/runtime";
import { invoke, listen } from "./host";

/** What the shell sends when it found, moved or lost the windows her threads go to. */
export const THREADS_EVENT = "eris://threads";

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The ends in `payload` that are whole: a thread's id and a box with some size. */
export function endsOf(payload: unknown): OutsideEnd[] {
  const ends = (payload as { ends?: unknown } | null)?.ends;
  if (!Array.isArray(ends)) return [];
  return ends.flatMap((e) => {
    const { id, x, y, w, h } = (e ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || !id || ![x, y, w, h].every(finite)) return [];
    if ((w as number) <= 0 || (h as number) <= 0) return [];
    return [{ id, x, y, w, h } as OutsideEnd];
  });
}

export function threadsHost(): OutsideHost {
  return {
    show: (report) => void invoke("eris_threads", { ...report }).catch(() => {}),
    placed(listener) {
      let off: (() => void) | undefined;
      let gone = false;
      void listen(THREADS_EVENT, ({ payload }) => {
        if (!gone) listener(endsOf(payload));
      }).then((stop) => {
        if (gone) stop();
        else off = stop;
      });
      return () => {
        gone = true;
        off?.();
      };
    },
  };
}
