// File acquisition owns the read signal until its book closes. Opening is transactional: the
// previous view stays usable while metadata and the first page's dimensions are read.
import { openBook } from "./open.js";
import { Coded, number, t } from "./words.js";

const nameOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const denied = (path) => new Coded(`Not allowed to read ${path}.`, "error.denied", { path });
const scopeOf = (path) => ({
  permission: "fs:read",
  paths: [`${path.slice(0, path.lastIndexOf("/"))}/**`],
});

export function createLoading(
  bridge,
  view,
  { byteSource, readBytes, pdfjs, startWorker = undefined },
) {
  let opening;
  const cancel = () => {
    opening?.abort();
    opening = undefined;
    view.progress?.(null);
  };
  return {
    cancel,
    /** Open `path`; without `ask` (a window coming back from a sleep) a refused read is not asked for. */
    async load(path, password, { ask = true } = {}) {
      cancel();
      const job = new AbortController();
      opening = job;
      const name = nameOf(path);
      const file = { path, scope: scopeOf(path) };
      let bytesRead = 0;
      const progress = (label, value = null, max = 1, detail = name) => {
        if (opening === job)
          view.progress?.({ label, value, max, detail, cancel: () => job.abort() });
      };
      const acquire = async () => {
        const raw = await byteSource({ bridge }, file, { signal: job.signal });
        // Probe inside the one-ask boundary: a URL can exist even when its fallback read is denied.
        await raw.read(0, Math.min(raw.size, 4096));
        return raw;
      };
      try {
        progress(t("progress.reading"));
        view.status(() => t("status.opening", { name }));
        let raw;
        try {
          raw = await acquire();
        } catch (error) {
          job.signal.throwIfAborted();
          if (error?.code !== "permission_denied" || !ask) throw error;
          const granted = await bridge
            .call("perm.request", {
              permission: file.scope,
              reason: t("permission.reason", { path }),
            })
            .catch(() => ({ granted: false }));
          job.signal.throwIfAborted();
          if (!granted.granted) throw denied(path);
          raw = await acquire();
        }
        const decoding = new WeakMap();
        const source = {
          size: raw.size,
          cancel: (reason) => job.abort(reason),
          async read(offset, length, signal) {
            job.signal.throwIfAborted();
            signal?.throwIfAborted();
            let input = raw;
            if (signal) {
              if (!decoding.has(signal))
                decoding.set(
                  signal,
                  byteSource({ bridge }, file, {
                    signal: AbortSignal.any([job.signal, signal]),
                  }),
                );
              input = await decoding.get(signal);
            }
            const bytes = await input.read(offset, length);
            signal?.throwIfAborted();
            job.signal.throwIfAborted();
            bytesRead += bytes.length;
            progress(t("progress.reading"), null, 1, t("progress.read", { n: number(bytesRead) }));
            return bytes;
          },
        };
        const book = await openBook(source, {
          name,
          path,
          password,
          pdfjs,
          startWorker,
          signal: job.signal,
          phase: (label) => progress(label),
          readAll: () =>
            readBytes({ bridge }, file, {
              signal: job.signal,
              onProgress: (done, total) =>
                progress(
                  t("progress.reading"),
                  done,
                  total,
                  t("progress.readOf", { done: number(done), total: number(total) }),
                ),
            }),
        });
        job.signal.throwIfAborted();
        return { name, size: source.size, book, cancel: () => job.abort() };
      } catch (error) {
        const cancelled = job.signal.aborted && job.signal.reason?.name === "AbortError";
        job.abort();
        if (cancelled)
          throw new Coded(`Opening ${name} was cancelled.`, "error.cancelled", { name });
        if (error?.code === "permission_denied") throw denied(path);
        if (error?.code)
          throw new Coded(`Could not read ${path}: ${error.code}.`, "error.read", {
            path,
            code: error.code,
          });
        throw error;
      } finally {
        if (opening === job) {
          opening = undefined;
          view.progress?.(null);
        }
      }
    },
  };
}
