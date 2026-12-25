// Made-up OS programs for the preview and the tests: the process table and the port holders of a
// made-up computer, and the committed outputs (tests/fixtures/live/) for the rest. As on macOS, lsof
// lists only the person's own processes, and ps and lsof answer nothing with exit code 1.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A process: `rss` in KiB, `listens` the address it holds (`127.0.0.1:8080`). An output by its program
 * or by its whole command line; null is a program that is not installed.
 * @typedef {{ pid: number, uid: number, rss: number, listens?: string }} Process
 * @typedef {{ uid: number, processes: Process[], outputs: Record<string, string | null> }} Machine
 */

const fixture = (/** @type {string} */ name) =>
  readFileSync(join(import.meta.dirname, "../tests/fixtures/live", name), "utf8");

/** @param {Partial<Machine>} [patch] @returns {Machine} */
export const fakeMachine = (patch = {}) => ({
  uid: 501,
  processes: [],
  ...patch,
  outputs: {
    "/usr/sbin/sysctl": fixture("sysctl.txt"),
    "/usr/sbin/ioreg": fixture("ioreg.txt"),
    "/usr/bin/pmset -g batt": fixture("pmset-batt.txt"),
    "/usr/bin/pmset -g therm": fixture("pmset-therm.txt"),
    "sysctl -n kern.osproductversion": "26.1\n",
    ...patch.outputs,
  },
});

/**
 * What a program prints and how it ends, or undefined when it is not installed.
 * @param {string} command @param {string[]} args @param {Machine} machine
 * @returns {{ code: number, stdout: string } | undefined}
 */
export function osAnswer(command, args, machine) {
  const line = [command, ...args].join(" ");
  const set = machine.outputs[line in machine.outputs ? line : command];
  if (set === null) return undefined;
  if (set !== undefined) return { code: 0, stdout: set };
  if (command === "/bin/ps") {
    const pid = Number(args[args.indexOf("-p") + 1]);
    const found = machine.processes.find((p) => p.pid === pid);
    return found ? { code: 0, stdout: ` ${found.pid} ${found.rss}\n` } : { code: 1, stdout: "" };
  }
  if (command === "/usr/sbin/lsof") {
    const port = args.find((a) => a.startsWith("-iTCP:"))?.slice("-iTCP:".length);
    const found = machine.processes.filter(
      (p) => p.uid === machine.uid && p.listens?.endsWith(`:${port}`),
    );
    const stdout = found.map((p, i) => `p${p.pid}\nf${10 + i}\nn${p.listens}\n`).join("");
    return { code: found.length ? 0 : 1, stdout };
  }
  return undefined;
}
