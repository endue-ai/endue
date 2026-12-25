// Linux's connections, from ss: a line for each socket, and under a TCP one an indented line with the
// counters the system keeps of it. UDP has no such line: how much went is then not known.
import { plainAddress } from "./zones.js";

/** The protocol, the state, two queues, both ends, and who holds the socket. */
const SOCKET = /^(tcp|udp)\s+(\S+)\s+\d+\s+\d+\s+(\S+):([\d*]+)\s+(\S+):([\d*]+)(.*)$/;
const HOLDER = /\("([^"]*)",pid=(\d+)/;

/** A counter of TCP's line; the system leaves out one that is still nothing. */
const counter = (/** @type {string} */ line, /** @type {string} */ name) =>
  new RegExp(`(?:^|\\s)${name}:(\\d+)`).exec(line)?.[1];

/**
 * A socket whose process the system does not name is another user's, or its process is done with it.
 * @param {string} text
 * @returns {import("./readers.js").Table}
 */
export function parseSs(text) {
  /** @type {import("./readers.js").Row[]} */
  const rows = [];
  let refused = 0;
  /** The row the next indented line is of. @type {import("./readers.js").Row | undefined} */
  let last;
  for (const line of text.split("\n")) {
    if (/^\s/.test(line)) {
      if (last?.protocol === "tcp") {
        const sent = counter(line, "bytes_sent") ?? counter(line, "bytes_acked");
        last.bytesIn = Number(counter(line, "bytes_received") ?? 0);
        last.bytesOut = Number(sent ?? 0);
      }
      continue;
    }
    last = undefined;
    if (line === "") continue;
    const found = SOCKET.exec(line);
    if (!found) {
      refused += 1;
      continue;
    }
    const [, protocol, state = "", local = "", localPort, address = "", port, rest = ""] = found;
    if (port === "*" || localPort === "*") continue;
    const [, process = null, pid] = HOLDER.exec(rest) ?? [];
    last = {
      ...{ pid: pid === undefined ? null : Number(pid), process },
      ...{ protocol: /** @type {"tcp" | "udp"} */ (protocol), state: stateOf(state) },
      ...{ localAddress: plainAddress(local), localPort: Number(localPort) },
      ...{ address: plainAddress(address), port: Number(port), bytesIn: null, bytesOut: null },
    };
    rows.push(last);
  }
  return { rows, refused };
}

/** A state by the one name both platforms have for it. */
const stateOf = (/** @type {string} */ state) =>
  state === "ESTAB" ? "established" : state.toLowerCase().replaceAll("-", "");
