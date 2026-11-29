// Connections that leave this Mac. A socket's local address names the interface it uses, and the
// prefix of that address tells the interface's own network from what lies beyond it.

const bare = (host) =>
  host
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "")
    .toLowerCase();

/** The address of an endpoint, without its port. */
export const hostOf = (endpoint) => bare(endpoint.replace(/:(?:\d+|\*)$/, ""));

const portOf = (endpoint) => /:(\d+)$/.exec(endpoint)?.[1];
const isLoopback = (host) => /^(?:127\.|::1$|::ffff:127\.)/.test(host);

function ipv4(host) {
  const parts = host.split(".");
  return parts.length === 4 && parts.every((part) => /^\d+$/.test(part))
    ? parts.reduce((sum, part) => sum * 256 + Number(part), 0)
    : undefined;
}

function isNear(remote, local, prefix) {
  if (/^fe[89ab]|^ff/.test(remote)) return true;
  const [from, to] = [ipv4(local), ipv4(remote)];
  if (from === undefined || to === undefined) return false;
  if (to >= ipv4("224.0.0.0")) return true;
  return prefix > 0 && prefix < 32 && (from ^ to) >>> (32 - prefix) === 0;
}

/** Each address of this Mac, with the interface that holds it. */
function ownAddresses(adapters) {
  const own = new Map();
  for (const adapter of adapters) {
    const { ipv4: four, ipv6: six } = adapter.fields;
    for (const address of [four, six].flatMap((list) => (list ? list.split(", ") : []))) {
      const [host, prefix] = address.split("/");
      own.set(bare(host), { adapter, prefix: Number(prefix) });
    }
  }
  return own;
}

/**
 * Open connections to other computers. Listening sockets, closing ones and those between two
 * addresses of this Mac are not among them.
 * @returns {{pid: string, adapter: string, remote: string, near: boolean, https: boolean}[]}
 */
export function flows(entries, adapters) {
  const own = ownAddresses(adapters);
  return entries.flatMap(({ pid, local, remote, protocol, state }) => {
    if (!remote || (protocol === "TCP" && state !== "ESTABLISHED")) return [];
    const [from, to] = [hostOf(local), hostOf(remote)];
    const held = own.get(from);
    if (!held || isLoopback(from) || isLoopback(to) || own.has(to)) return [];
    return [
      {
        pid,
        adapter: held.adapter.id,
        remote: to,
        near: isNear(to, from, held.prefix),
        https: portOf(remote) === "443",
      },
    ];
  });
}
