// The signal program: `/bin/kill` by its full path, a signal from a fixed list, and process ids as
// decimal integers. Nothing else ever reaches it, and what is wrong fails before anything runs.

export const KILL = "/bin/kill";
/** Terminate first; kill only when the person asks for it. */
export const SIGNALS = ["TERM", "KILL"];

/**
 * The signal program's arguments, or an error. Never 0, 1 or a negative id: a group, init or every
 * process the person may signal.
 * @param {string} signal @param {number[]} pids
 */
export function killArgs(signal, pids) {
  if (!SIGNALS.includes(signal)) throw new Error(`not a signal Ports sends: ${signal}`);
  if (!Array.isArray(pids) || pids.length === 0) throw new Error("no process to signal");
  for (const pid of pids)
    if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid < 2)
      throw new Error(`not a process id: ${pid}`);
  return ["-s", signal, ...pids.map((pid) => pid.toString(10))];
}

/**
 * Send a signal to processes through the app's runner.
 * @param {ReturnType<typeof import("./run.js").createRunner>["run"]} run
 * @param {string} signal @param {number[]} pids @param {AbortSignal} abort
 */
export function send(run, signal, pids, abort) {
  try {
    const args = killArgs(signal, pids);
    return run({ program: KILL, env: { LC_ALL: "C" }, args: () => args }, {}, abort);
  } catch (error) {
    return Promise.reject(error);
  }
}
