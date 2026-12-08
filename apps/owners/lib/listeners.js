// The TCP sockets that listen: lsof's on macOS, ss's on Linux. An IPv4 and an IPv6 bind of one port
// by one process are one listener with the wider bind.

/** @typedef {import("./types.js").Listener & { family: 4 | 6 }} Bind */

const ANY = new Set(["*", "0.0.0.0", "::"]);

/** How far a bind reaches: every address, one of this computer's, or only this computer. */
function reach(address) {
  if (address === "*") return 2;
  return address === "::1" || /^(?:::ffff:)?127\./i.test(address) ? 0 : 1;
}

/** A bind's address without brackets or its interface (`127.0.0.53%lo`), `*` for every address. */
function bare(address) {
  const plain = address.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  return ANY.has(plain) ? "*" : plain;
}

/**
 * The listeners a list of binds comes to, in the order they first appear.
 * @param {Bind[]} binds
 * @returns {import("./types.js").Listener[]}
 */
function listeners(binds) {
  /** @type {Array<{ listener: import("./types.js").Listener, families: Set<4 | 6> }>} */
  const all = [];
  const seen = new Set();
  const ports = new Map();
  for (const { pid, address, port, family } of binds) {
    // A socket of nobody known has no process to share a port with: the same bind twice is one.
    const id = `${pid} ${port} ${address} ${pid === null ? "" : family}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const held = pid === null ? [] : (ports.get(`${pid} ${port}`) ?? []);
    const other = held.find((/** @type {typeof all[0]} */ one) => !one.families.has(family));
    if (other) {
      other.families.add(family);
      if (reach(address) > reach(other.listener.address)) other.listener.address = address;
      continue;
    }
    const one = { listener: { pid, address, port }, families: new Set([family]) };
    all.push(one);
    ports.set(`${pid} ${port}`, [...held, one]);
  }
  return all.map((one) => one.listener);
}

/**
 * lsof's fields: `p` and the pid, then `t` (IPv4 or IPv6) and `n` (`address:port`) for each socket.
 * @param {string} text
 */
export function parseLsofListeners(text) {
  /** @type {Bind[]} */
  const binds = [];
  let pid = 0;
  /** @type {4 | 6} */
  let family = 4;
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    if (line.startsWith("p")) pid = Number(value);
    else if (line.startsWith("t")) family = value === "IPv6" ? 6 : 4;
    else if (line.startsWith("n")) {
      const [, address, port] = /^(.+):(\d+)$/.exec(value) ?? [];
      if (address) binds.push({ pid, address: bare(address), port: Number(port), family });
    }
  }
  return listeners(binds);
}

/**
 * ss's lines: the state, two queues, `address:port`, the peer, and the processes that hold the
 * socket when they are the person's own. A bind of `*` takes IPv6 and IPv4.
 * @param {string} text
 */
export function parseSs(text) {
  /** @type {Bind[]} */
  const binds = [];
  for (const line of text.split("\n")) {
    const [, local, port, users] =
      /^(?:[A-Z]\S*\s+)?\d+\s+\d+\s+(\S+):(\d+)\s+\S+(.*)$/.exec(line.trim()) ?? [];
    if (!local) continue;
    /** @type {4 | 6} */
    const family = local === "*" || local.includes(":") ? 6 : 4;
    const pids = [.../** @type {string} */ (users).matchAll(/\("[^"]*",pid=(\d+),fd=\d+\)/g)].map(
      (one) => Number(one[1]),
    );
    for (const pid of pids.length > 0 ? pids : [null])
      binds.push({ pid, address: bare(local), port: Number(port), family });
  }
  return listeners(binds);
}
