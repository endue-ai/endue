/** A command can start its follow-up read before it settles. Only the latest request redraws. */
export function projectRequests(live: () => boolean, draw: () => void, denied: () => void) {
  let generation = 0;
  const progress = { busy: false, writing: false, error: "" };
  async function run<T>(fetch: () => Promise<T>, apply: (value: T) => void, write = false) {
    if (!live() || progress.busy) return;
    const current = ++generation;
    progress.busy = true;
    progress.writing = write;
    progress.error = "";
    draw();
    try {
      const value = await fetch();
      if (!live()) return;
      progress.busy = false;
      progress.writing = false;
      apply(value);
    } catch (e) {
      if (!live()) return;
      progress.error = e instanceof Error ? e.message : String(e);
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
