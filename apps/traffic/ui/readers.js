// Which of the system's programs lists its connections, by full path, what it is asked, and how its
// answer is read. One sample each; none asks another machine for anything unless names are wanted.
import { parseNettop } from "./nettop.js";
import { parseSs } from "./ss.js";

/**
 * A connection as the system lists it. `pid` is null when the system does not say whose it is, the
 * bytes when it counts none. `name` is the address's, when it was looked up.
 * @typedef {{ pid: number | null, process: string | null, protocol: "tcp" | "udp",
 *   state: string | null, localAddress: string, localPort: number, address: string, name?: string,
 *   port: number, bytesIn: number | null, bytesOut: number | null }} Row
 */

/** The rows, and how many lines the system did not write in full. @typedef {{ rows: Row[], refused: number }} Table */

/** Each platform's programs: the first that is there is the one that runs. */
export const PROGRAMS = {
  macos: ["/usr/bin/nettop"],
  linux: ["/usr/bin/ss", "/usr/sbin/ss"],
};

/**
 * With names on, the program itself asks the DNS server for them: nettop without -n. ss prints
 * addresses unless it is given -r; its -n is about the names of ports.
 */
const READERS = {
  macos: {
    programs: PROGRAMS.macos,
    env: { LC_ALL: "en_US.UTF-8" },
    args: ({ names = false } = {}) => ["-L", "1", ...(names ? [] : ["-n"]), "-x"],
    parse: parseNettop,
  },
  linux: {
    programs: PROGRAMS.linux,
    env: { LC_ALL: "C.UTF-8" },
    args: ({ names = false } = {}) => [
      "-H",
      "-n",
      ...(names ? ["-r"] : []),
      "-t",
      "-u",
      "-i",
      "-p",
      "-e",
    ],
    parse: parseSs,
  },
};

/** @param {string | undefined} platform */
export const readerFor = (platform) =>
  platform === "macos" || platform === "linux" ? READERS[platform] : "unsupported";
