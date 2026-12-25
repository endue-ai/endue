// macOS's connections, from nettop: a line for each process, and under it one for each of its sockets
// with the bytes it carried each way so far.
import { plainAddress } from "./zones.js";

/** The time, then the process's name and id; what it does not have is empty. */
const PROCESS = /^[\d:.]+,([^<]+)\.(\d+),,,/;
/** The time, the protocol, both ends, the interface, the state, and the bytes in and out. */
const SOCKET = /^[\d:.]+,(tcp|udp|quic)([46]) (\S+)<->([^\s,]+),[^,]*,([^,]*),(\d*),(\d*),/;
/** An address and its port, as each version of IP has them written. */
const ENDS = { 4: /^(.+):([\d*]+)$/, 6: /^(.+)\.([\d*]+)$/ };

const bytes = (/** @type {string} */ text) => (text === "" ? null : Number(text));

/** @param {string} text @returns {import("./readers.js").Table} */
export function parseNettop(text) {
  /** @type {import("./readers.js").Row[]} */
  const rows = [];
  let holder = {
    pid: /** @type {number | null} */ (null),
    process: /** @type {string | null} */ (null),
  };
  // Even with nothing to list it writes what its columns are.
  let refused = text.startsWith("time,") ? 0 : 1;
  for (const line of text.split("\n")) {
    if (line === "" || line.startsWith("time,")) continue;
    const [, name, id] = PROCESS.exec(line) ?? [];
    if (id !== undefined) {
      holder = { pid: Number(id), process: name ?? null };
      continue;
    }
    const [, kind, version, from = "", to = "", state = "", came = "", went = ""] =
      SOCKET.exec(line) ?? [];
    const end = ENDS[version === "6" ? 6 : 4];
    const [, localAddress = "", localPort = ""] = end.exec(from) ?? [];
    const [, address = "", port = ""] = end.exec(to) ?? [];
    if (!localPort || !port) {
      refused += 1;
      if (!line.includes("<->")) holder = { pid: null, process: null };
      continue;
    }
    if (port === "*" || localPort === "*") continue;
    rows.push({
      ...{
        ...holder,
        protocol: kind === "tcp" ? "tcp" : "udp",
        state: state.toLowerCase() || null,
      },
      ...{ localAddress: plainAddress(localAddress), localPort: Number(localPort) },
      ...{ address: plainAddress(address), port: Number(port) },
      ...{ bytesIn: bytes(came), bytesOut: bytes(went) },
    });
  }
  return { rows, refused };
}
