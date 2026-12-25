// Runs one reader's program to its end, under a scope that holds that program alone. A program the
// person has not allowed is never asked for here, only by allow(), which a press calls: until then it
// is not tried again, and neither is one that is not installed.
import { PROGRAMS } from "./os.js";
import { CLOCK } from "./reading.js";

/** @typedef {import("./os.js").Output} Output */

/** How long a program may take. */
const RUN_MS = 5_000;

/**
 * @param {{
 *   bridge: import("../net.js").Bridge,
 *   procs: import("../proc.js").Procs,
 *   clock?: import("./reading.js").Clock,
 * }} deps
 */
export function createPrograms({ bridge, procs, clock = CLOCK }) {
  /** @type {Set<string>} */
  const refused = new Set();
  /** @type {Set<string>} */
  const absent = new Set();

  /** @param {string} program @param {string[]} args @param {AbortSignal} signal @returns {Promise<Output | undefined>} */
  function finish(program, args, signal) {
    return new Promise((resolve, reject) => {
      /** @type {Record<string, string[]>} */
      const lines = { stdout: [], stderr: [] };
      let stopped = false;
      /** @type {(() => unknown) | undefined} */
      let kill;
      const stop = () => {
        stopped = true;
        kill?.();
        end(undefined);
      };
      const timer = clock.setTimeout(stop, RUN_MS);
      signal.addEventListener("abort", stop, { once: true });
      const clear = () => {
        clock.clearTimeout(timer);
        signal.removeEventListener("abort", stop);
      };
      const end = (/** @type {Output | undefined} */ output) => {
        clear();
        resolve(output);
      };
      procs
        .start(program, args, {
          ask: false,
          env: { LC_ALL: "C" },
          onLine: (stream, text) => lines[stream]?.push(text),
          onExit: (code) =>
            end({
              code: code ?? -1,
              stdout: (lines.stdout ?? []).join("\n"),
              stderr: (lines.stderr ?? []).join("\n"),
            }),
        })
        .then((handle) => {
          kill = handle.kill;
          if (stopped) kill();
        })
        .catch((error) => {
          clear();
          reject(error);
        });
    });
  }

  return {
    /**
     * What the reader's program answers; undefined when there is none, "refused" when the person has
     * not allowed it.
     * @param {import("./os.js").Reader} reader @param {AbortSignal} signal @param {number} [subject]
     * @returns {Promise<Output | undefined | "refused">}
     */
    async run({ program, args }, signal, subject) {
      if (refused.has(program)) return "refused";
      if (absent.has(program) || signal.aborted) return undefined;
      try {
        return await finish(program, args(subject), signal);
      } catch (error) {
        const { code } = /** @type {{ code?: string }} */ (error ?? {});
        if (code === "not_found") absent.add(program);
        if (code !== "permission_denied") return undefined;
        refused.add(program);
        return "refused";
      }
    },
    /** Ask for all of them at once; only from a person's press. @param {string} reason */
    async allow(reason) {
      const answer = await bridge
        .call("perm.request", {
          permission: { permission: "proc:spawn", commands: [...PROGRAMS] },
          reason,
          duration: "always",
          again: true,
        })
        .catch(() => undefined);
      if (answer?.granted !== true) return false;
      refused.clear();
      return true;
    },
  };
}

/** @typedef {ReturnType<typeof createPrograms>["run"]} Run */
