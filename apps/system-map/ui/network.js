import { idFor, msg, node, profile } from "./model.js";

// 0xffffff00, as ifconfig prints a mask, is /24.
const prefix = (mask) => [...Number.parseInt(mask, 16).toString(2)].filter((b) => b === "1").length;

export function interfaces(text) {
  const adapters = [];
  let current;
  for (const line of text.split("\n")) {
    const head = /^(\S+): flags=\w+<([^>]*)> mtu (\d+)/.exec(line);
    if (head) {
      const [, name, flags, mtu] = head;
      current = node(idFor("interface", name), name, { flags, mtu });
      if (/^(utun|tun|tap|ipsec|ppp)\d+$/i.test(name)) current.fields.kind = msg("network.tunnel");
      adapters.push(current);
    } else if (current) {
      const field = /^\s*(inet6?|ether|status:)\s+(\S+)/.exec(line);
      if (!field) continue;
      const key = { inet: "ipv4", inet6: "ipv6", ether: "mac", "status:": "status" }[field[1]];
      const mask = key === "ipv4" && /netmask 0x([\da-f]{8})/i.exec(line)?.[1];
      const length = mask ? prefix(mask) : key === "ipv6" && /prefixlen (\d+)/.exec(line)?.[1];
      const value = length ? `${field[2]}/${length}` : field[2];
      current.fields[key] = [current.fields[key], value].filter(Boolean).join(", ");
    }
  }
  return adapters;
}

export function vpn(text) {
  return text.split("\n").flatMap((line) => {
    const m = /^\s*\*?\s*\(([^)]+)\)\s+([\w-]+)\s+(.+?)\s+"(.+)"\s*(?:\[(.*)\])?\s*$/.exec(line);
    return m ? [node(idFor("vpn", m[2]), m[4], { status: m[1], kind: m[3], service: m[5] })] : [];
  });
}

/** The network services that hold an address, in the order macOS prefers them. */
export function services(text) {
  return profile(text, "SPNetworkDataType")
    .filter((r) => r.interface && r.IPv4?.Addresses?.length)
    .sort((a, b) => (a.spnetwork_service_order ?? 0) - (b.spnetwork_service_order ?? 0))
    .map((r) => ({
      name: r._name ?? r.interface,
      interface: r.interface,
      wireless: r.type === "AirPort",
      router: r.IPv4.Router,
    }));
}

/** The router of each service, once per address. */
export function routers(text) {
  const found = new Map();
  for (const service of services(text)) {
    const { router } = service;
    if (!router) continue;
    if (!found.has(router))
      found.set(router, node(idFor("router", router), router, { address: router }));
    const { fields } = found.get(router);
    fields.interface = [fields.interface, service.interface].filter(Boolean).join(", ");
    fields.service = [fields.service, service.name].filter(Boolean).join(", ");
  }
  return [...found.values()];
}

export function peers(text) {
  return text.split("\n").flatMap((line) => {
    const arp = /\(([^)]+)\) at (\S+) on (\S+)/.exec(line);
    const ndp = /^\s*([\da-f:]+(?:%\S+)?)\s+(\S+)\s+(\S+)/i.exec(line);
    const match = arp ?? ndp;
    if (!match || (!arp && !match[1].includes(":"))) return [];
    return [
      node(idFor("peer", match[1], match[3]), match[1], {
        address: match[1],
        mac: match[2],
        interface: match[3],
      }),
    ];
  });
}

// lsof's tagged records start at p (process) and f (file). A TCP status can follow the address.
export function sockets(text) {
  const entries = [];
  let pid, owner, record;
  for (const line of text.split("\n")) {
    const value = line.slice(1);
    switch (line[0]) {
      case "p":
        pid = value;
        owner = undefined;
        record = undefined;
        break;
      case "c":
        owner = value;
        break;
      case "f":
        record = { pid, owner, fd: value };
        entries.push(record);
        break;
      case "P":
        if (record) record.protocol = value;
        break;
      case "n":
        if (record) [record.local, record.remote] = value.split("->");
        break;
      case "T":
        if (record && value.startsWith("ST=")) record.state = value.slice(3);
        break;
    }
  }
  return entries.filter((r) => r.pid && r.local && r.protocol);
}

export function socketNode(s, context) {
  const { local, remote, protocol, state, pid, owner, fd } = s;
  const fields = { protocol, local, remote, status: state, pid, process: owner, fd };
  if (!remote) {
    const host = local.replace(/:\d+$|:\*$/, "").replace(/^\[|\]$/g, "");
    const scope = ["*", "0.0.0.0", "::"].includes(host)
      ? "wildcard"
      : /^(?:127\.|::1$|::ffff:127\.)/i.test(host)
        ? "loopback"
        : "interface";
    fields.binding = msg(`scope.${scope}`);
  }
  return node(
    idFor(context, pid, fd, protocol, local, remote),
    remote ? `${local} → ${remote}` : `${protocol} ${local}`,
    fields,
  );
}
