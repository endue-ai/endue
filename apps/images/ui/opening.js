// Opening one file: its bytes through the SDK's readBytes (ranges, with progress), one ask for its
// folder when the grants do not cover it, then decoding (decoding.js). One opening runs at a time:
// a new one, or Cancel on the progress bar, stops the read and ends the decoding worker, and the
// image on screen stays as it was.
import { decodeFile, release } from "./decoding.js";
import { Coded, number, t } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppBridge} AppBridge
 * @typedef {import("@endue-ai/bridge").Permission} Permission
 * @typedef {import("./decode.js").Decoded} Decoded
 * @typedef {import("./decoding.js").StartWorker} StartWorker
 * @typedef {{ label: string, value: number | null, max: number, detail: string, cancel(): void }} Progress
 * @typedef {{ progress?(value: Progress | null): void }} ProgressView
 * @typedef {{ read: typeof import("@endue-ai/app-sdk").readBytes, startWorker?: StartWorker }} Options
 */

const nameOf = (/** @type {string} */ path) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (/** @type {string} */ path) => {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? path : path.slice(0, slash);
};
/** The scope a read carries: the file's whole folder, so one ask covers its neighbours too. */
export function scopeOf(/** @type {string} */ path) {
  /** @type {{ permission: "fs:read", paths: string[] }} */
  const scope = { permission: "fs:read", paths: [`${folderOf(path)}/**`] };
  return scope;
}
const codeOf = (/** @type {unknown} */ error) =>
  /** @type {{ code?: string }} */ (error)?.code ?? "error";
/** A failed read in words, never the bridge's code (#162, finding 20). */
const WHY = /** @type {Record<string, string>} */ ({
  not_found: ": there is no file at that path",
  io_error: ": the system could not read it",
  timeout: ": reading it took too long",
});
/** The message that words each reason a read failed. */
const READ_ID = /** @type {Record<string, string>} */ ({
  not_found: "error.readNotFound",
  io_error: "error.readIo",
  timeout: "error.readTimeout",
});
const unread = (/** @type {string} */ path, /** @type {unknown} */ error) =>
  new Coded(
    `Could not read ${path}${WHY[codeOf(error)] ?? ""}.`,
    READ_ID[codeOf(error)] ?? "error.read",
    { path },
  );
/** The "{done} of {total} {unit}" detail of a progress bar, counted in the desk's language. */
const counted = (
  /** @type {number} */ done,
  /** @type {number} */ total,
  /** @type {"bytes" | "rows"} */ unit,
) => t(`progress.${unit}`, { done: number(done), total: number(total) });

/**
 * @param {Pick<AppBridge, "call">} bridge
 * @param {ProgressView} view
 * @param {Options} options
 */
export function createOpening(bridge, view, { read: readBytes, startWorker }) {
  /** @type {AbortController | undefined} */
  let job;
  /** @type {string | undefined} */
  let jobBuffer;

  /** The whole file; a refusal asks once for the file's folder, when `ask` says so, and reads again. */
  const read = async (
    /** @type {string} */ path,
    /** @type {AbortSignal} */ signal,
    /** @type {(done: number, total: number) => void} */ onProgress,
    ask = true,
  ) => {
    const scope = scopeOf(path);
    const refused = new Coded(`Not allowed to read ${path}.`, "error.denied", { path });
    const call = () => readBytes({ bridge }, { path, scope }, { signal, onProgress });
    const failed = (/** @type {unknown} */ e) =>
      codeOf(e) === "permission_denied" ? refused : unread(path, e);
    try {
      return await call();
    } catch (error) {
      if (signal.aborted) throw error;
      if (codeOf(error) !== "permission_denied" || !ask) throw failed(error);
    }
    // perm.request answers a refusal as a result; a failed ask counts as one.
    const decision = await bridge
      .call("perm.request", {
        permission: /** @type {Permission} */ (scope),
        reason: t("permission.reason", { path }),
      })
      .catch(() => ({ granted: false }));
    signal.throwIfAborted();
    if (!decision.granted) throw refused;
    try {
      return await call();
    } catch (error) {
      if (signal.aborted) throw error;
      throw failed(error);
    }
  };

  /** Stop the opening in progress; answers the buffer it was for. */
  const stop = () => {
    const buffer = jobBuffer;
    job?.abort();
    job = undefined;
    jobBuffer = undefined;
    view.progress?.(null);
    return buffer;
  };

  return {
    /** The buffer being opened, if any. */
    pending: () => jobBuffer,
    stop,
    /**
     * Read and decode one file. Decoding never throws: a file it cannot show is a details view;
     * a stopped opening throws `Opening <name> was cancelled.`
     * @param {string} buffer
     * @param {string} path
     * @param {{ ask?: boolean }} [how] ask: false asks the person nothing (a window waking)
     * @returns {Promise<{ size: number, decoded: Decoded }>}
     */
    async load(buffer, path, { ask = true } = {}) {
      stop();
      const mine = new AbortController();
      job = mine;
      jobBuffer = buffer;
      const name = nameOf(path);
      const report = (
        /** @type {string} */ label,
        /** @type {number | null} */ value,
        /** @type {number} */ max,
        /** @type {string} */ detail,
      ) => {
        if (job === mine)
          view.progress?.({ label, value, max, detail, cancel: () => mine.abort() });
      };
      try {
        report(t("progress.reading"), null, 1, name);
        const bytes = await read(
          path,
          mine.signal,
          (done, total) =>
            report(t("progress.reading"), done, total, counted(done, total, "bytes")),
          ask,
        );
        mine.signal.throwIfAborted();
        const size = bytes.length;
        report(t("progress.decoding"), null, 1, name);
        const decoded = await decodeFile(bytes, path, {
          signal: mine.signal,
          startWorker,
          progress: (done, total) =>
            report(t("progress.decoding"), done, total, counted(done, total, "rows")),
        });
        if (mine.signal.aborted) {
          release(decoded);
          mine.signal.throwIfAborted();
        }
        return { size, decoded };
      } catch (error) {
        if (mine.signal.aborted)
          throw new Coded(`Opening ${name} was cancelled.`, "error.cancelled", { name });
        throw error;
      } finally {
        if (job === mine) {
          job = undefined;
          jobBuffer = undefined;
          view.progress?.(null);
        }
      }
    },
  };
}
