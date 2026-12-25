// The programs of this Mac that use something: the traffic each has, through which interface and
// router, and the order the map shows them in.
import { flows } from "./flows.js";
import { msg, several } from "./model.js";

/** Applications, then the other programs, each with the processes it runs as. */
export function clientsOf(apps) {
  const clients = [];
  const programs = new Map();
  for (const item of apps.children) {
    if (item.id !== "otherProcesses") {
      const pids = item.children.map((process) => process.fields.pid);
      const shown = /\/Applications\/|\/Finder\.app$/.test(String(item.fields.path));
      clients.push({ item, pids, app: true, shown });
      continue;
    }
    for (const process of item.children) {
      const path = process.fields.path;
      if (!programs.has(path)) programs.set(path, { item: process, pids: [], app: false });
      programs.get(path).pids.push(process.fields.pid);
    }
  }
  return [...clients, ...programs.values()].map((c) => ({ ...c, far: 0, near: 0, files: 0 }));
}

/** Programs with a use come first, the apps people open before the ones that run by themselves. */
export function order(a, b) {
  const score = (c) => [c.files, c.shown && c.far + c.near, c.far + c.near, c.shown, c.app];
  const [x, y] = [score(a), score(b)];
  const at = x.findIndex((value, i) => Boolean(value) !== Boolean(y[i]));
  return at < 0 ? 0 : Number(Boolean(y[at])) - Number(Boolean(x[at]));
}

/** The programs with a use of one kind, in the order a path names them. */
export const users = (clients, kind) =>
  clients.filter((c) => c[kind]).sort((a, b) => order(a, b) || b[kind] - a[kind]);

/** Network: who is connected to what, through which interface and which router. */
export function connections(board, clients, network, entries, services) {
  const group = (id) => network.children.find((n) => n.id === id);
  const adapters = group("interfaces").children;
  const open = flows(entries, adapters);
  const byPid = new Map(clients.flatMap((c) => c.pids.map((pid) => [pid, c])));
  const traffic = new Map();
  for (const flow of open) {
    const client = byPid.get(flow.pid);
    if (!traffic.has(flow.adapter))
      traffic.set(flow.adapter, { far: new Set(), near: new Set(), count: 0 });
    const seen = traffic.get(flow.adapter);
    seen[flow.near ? "near" : "far"].add(flow.remote);
    seen.count += 1;
    if (!client) continue;
    client[flow.near ? "near" : "far"] += 1;
    const path = flow.near ? "nearby" : "internet";
    const facts = flow.https ? { https: 1 } : { other: 1 };
    board.uses.add(path, client.item.id, flow.adapter, "traffic", facts);
  }

  const serviceOf = (adapter) => services.find((s) => s.interface === adapter.label);
  const rank = (adapter) => traffic.get(adapter.id)?.count ?? 0;
  const held = adapters
    .filter((a) => rank(a) || serviceOf(a))
    .sort(
      (a, b) =>
        rank(b) - rank(a) || services.indexOf(serviceOf(a)) - services.indexOf(serviceOf(b)),
    );
  board.cells.network = held.map((adapter) => {
    const service = serviceOf(adapter);
    const kind = adapter.fields.kind ? "tunnel" : service?.wireless ? "wifi" : "ethernet";
    const label = service?.name ?? adapter.label;
    const sub = service ? adapter.label : adapter.fields.kind && msg("map.tunnel");
    return { id: adapter.id, node: adapter.id, kind, label, sub };
  });

  const far = new Set(held.flatMap((a) => [...(traffic.get(a.id)?.far ?? [])]));
  const near = new Set(held.flatMap((a) => [...(traffic.get(a.id)?.near ?? [])]));
  const routed = held.filter((a) => serviceOf(a)?.router);
  const gateways = [...new Set(routed.map((a) => serviceOf(a).router))];
  const count = (set) => (set.size === 1 ? [...set][0] : msg("map.addresses", { count: set.size }));
  if (gateways.length)
    board.outside.push({
      id: "router",
      node: gateways.length > 1 ? "routers" : group("routers")?.children[0]?.id,
      kind: "router",
      branch: "network",
      label: msg("map.router"),
      sub: several(gateways),
    });
  if (far.size)
    board.outside.push({
      id: "servers",
      node: "connections",
      kind: "servers",
      branch: "network",
      label: msg("map.servers"),
      sub: count(far),
    });
  if (near.size)
    board.outside.push({
      id: "nearby",
      node: "connections",
      kind: "nearby",
      branch: "network",
      label: msg("map.nearby"),
      sub: count(near),
    });

  const through = [];
  for (const adapter of held) {
    const seen = traffic.get(adapter.id);
    const service = serviceOf(adapter);
    if (seen?.near.size) board.uses.add("nearby", adapter.id, "nearby", "nearby");
    if (seen?.far.size && service?.router) {
      board.uses.add("internet", adapter.id, "router", service.wireless ? "wifi" : "wired");
      board.uses.add("internet", "router", "servers", "internet");
      through.unshift(msg("map.router"));
    } else if (seen?.far.size)
      board.uses.add("internet", adapter.id, "servers", adapter.fields.kind ? "tunnel" : "direct");
    else if (service?.router) board.links.push({ from: adapter.id, to: "router" });
  }

  const names = (kind) => users(clients, kind).map((c) => c.item.label);
  const passed = (kind) =>
    board.cells.network.filter((c) => traffic.get(c.id)?.[kind].size).map((c) => c.label);
  if (far.size)
    board.paths.push({
      id: "internet",
      leaves: true,
      steps: [several(names("far")), several(passed("far")), through[0], msg("map.servers")],
    });
  if (near.size)
    board.paths.push({
      id: "nearby",
      leaves: true,
      steps: [several(names("near")), several(passed("near")), msg("map.nearby")],
    });
}
