// One sample: the system's table of connections, and beside it the process table and the two commands
// the owners' join reads.
import { join, readersFor } from "@endue-ai/owners/index.js";
import { createNames } from "./names.js";
import { readerFor } from "./readers.js";
import { Trouble } from "./run.js";

/**
 * @typedef {import("@endue-ai/owners/types.js").Owner} Owner
 * @typedef {import("./readers.js").Row} Row
 * @typedef {{ at: number, rows: Row[], refused: number, owners: Map<number, Owner>,
 *   starts?: Map<number, string>, feeds?: { runs?: any[], terminals?: any[] } }} Sample `at` is when
 *   the counters were read; `owners` and `starts` (when each process started, as ps says) are by pid;
 *   `feeds` are the rows of the commands that answered
 */

/**
 * @param {{
 *   run: ReturnType<typeof import("./run.js").createRunner>["run"],
 *   sources: Pick<ReturnType<typeof import("./sources.js").createSources>, "read">,
 *   clock: import("./sampler.js").Clock,
 *   platform: string | undefined,
 *   names: () => boolean,
 * }} deps `names` is whether the system may look up the names of addresses
 */
export function createLook({ run, sources, clock, platform, names }) {
  const reader = readerFor(platform);
  const owned = readersFor(platform);
  if (reader === "unsupported" || owned === "unsupported") return undefined;
  /** The one of the reader's programs this computer has, once it answered. */
  let program = "";
  const known = createNames();
  let asking = false;

  async function connections(/** @type {AbortSignal} */ signal, options = {}) {
    let missing;
    for (const one of program ? [program] : reader.programs) {
      try {
        const { text, complaints, code } = await run({ ...reader, program: one }, options, signal);
        const at = clock.now();
        const { rows, refused } = reader.parse(text);
        if (code === null || (code !== 0 && rows.length === 0)) throw new Trouble("failed", one);
        program = one;
        return { at, rows, refused: Math.max(refused + complaints, code === 0 ? 0 : 1) };
      } catch (error) {
        if (!(error instanceof Trouble) || error.kind !== "missing") throw error;
        missing = error;
      }
    }
    program = "";
    throw missing;
  }

  /** Read the rows once more, with names. They may take the DNS server a while, so no sample waits. */
  async function lookUp(/** @type {Row[]} */ rows, /** @type {AbortSignal} */ signal) {
    if (asking || !known.wanted(rows)) return;
    asking = true;
    const named = await connections(signal, { names: true }).catch(() => ({ rows: [] }));
    if (names()) known.learn(rows, named.rows);
    asking = false;
  }

  async function processes(/** @type {AbortSignal} */ signal) {
    const { text, code, pid } = await run(owned.processes, {}, signal);
    const all = owned.processes.parse(text);
    if (code === null || all.length === 0) throw new Trouble("failed", owned.processes.program);
    // ps is the desk's own child, so the process above it is the person's. It may itself be root's.
    const above = all.find((one) => one.pid === pid)?.ppid;
    return { all, user: all.find((one) => one.pid === above)?.user ?? "" };
  }

  /** @param {AbortSignal} signal @returns {Promise<Sample>} */
  return async function look(signal) {
    const [table, { all, user }, feeds] = await Promise.all([
      connections(signal),
      processes(signal),
      sources.read(),
    ]);
    if (names()) void lookUp(table.rows, signal);
    else known.clear();
    const at = new Date(table.at).toISOString();
    const answer = join({ platform, processes: all, user, at, ...feeds });
    const owners = new Map(answer.processes.map(({ pid, owner }) => [pid, owner]));
    const starts = new Map(answer.processes.map(({ pid, started }) => [pid, started]));
    return { ...table, rows: known.on(table.rows), owners, starts, feeds };
  };
}
