// What each of the app's commands does, and how an agent is answered.

/** The kinds of owner there are. */
export const KINDS = ["run", "agent", "terminal", "container", "app", "shell", "system", "unknown"];

/** @typedef {import("./model.js").Connection} Connection */
/** @typedef {import("./journal-lines.js").Destination} Destination */

const iso = (/** @type {number} */ at) => new Date(at).toISOString();

const connectionOf = (/** @type {Connection} */ one) => ({
  ...{ pid: one.pid, process: one.process, owner: one.owner, remote: one.remote },
  ...(one.name ? { name: one.name } : {}),
  ...{ port: one.port, protocol: one.protocol, state: one.state },
  zone: one.zone === "outside" ? "outside" : "your network",
  ...{ bytesIn: one.bytesIn, bytesOut: one.bytesOut },
  ...(one.rateIn === null ? {} : { rateIn: one.rateIn }),
  ...(one.rateOut === null ? {} : { rateOut: one.rateOut }),
  ...{ firstSeen: iso(one.firstSeen), lastSeen: iso(one.lastSeen) },
});

const destinationOf = (/** @type {Destination} */ one) => ({
  ...{ owner: one.owner, address: one.address, ports: one.ports },
  ...{ bytesIn: one.bytesIn, bytesOut: one.bytesOut },
  ...{ firstSeen: iso(one.firstSeen), lastSeen: iso(one.lastSeen) },
});

/** How much went to and from a destination. */
export const moved = (/** @type {Destination} */ { bytesIn, bytesOut }) =>
  (bytesIn ?? 0) + (bytesOut ?? 0);

/** The busiest first. */
export const busiest = (/** @type {Destination[]} */ all) =>
  [...all].sort((a, b) => moved(b) - moved(a) || (a.id < b.id ? -1 : 1));

/**
 * @param {{
 *   newest: () => Promise<import("./model.js").Look>,
 *   destinations: (since?: number) => Promise<Destination[]>,
 *   clear: () => Promise<void>,
 *   t: (id: string, params?: Record<string, string | number>) => string,
 *   judged?: (one: Destination) => { verdict?: "usual" | "new", learning: boolean },
 * }} app `newest` answers a look no older than the pace; `judged` is how the rules judged a
 *   destination, and whether its owner's usual set is still learning
 * @returns {Record<string, (args: any) => any>}
 */
export function commandsOf({ newest, destinations, clear, t, judged }) {
  /** Whether an owner is of the kind and the run that were asked for. */
  function asked(/** @type {{ owner?: string, run?: string }} */ { owner, run }) {
    if (owner && !KINDS.includes(owner))
      throw new Error(t("wrong.owner", { kinds: KINDS.join(", ") }));
    return (/** @type {Connection["owner"]} */ one) =>
      (!owner || one.kind === owner) && (!run || one.runId === run);
  }

  function time(/** @type {string | undefined} */ text) {
    if (text === undefined) return undefined;
    const at = Date.parse(text);
    if (Number.isNaN(at)) throw new Error(t("wrong.time"));
    return at;
  }

  return {
    "endue.traffic.connections": async (args) => {
      const mine = asked(args);
      const look = await newest();
      const { pid } = args;
      const found = look.connections
        .filter(({ owner }) => mine(owner))
        .filter((one) => pid === undefined || one.pid === pid);
      return {
        ...{ sampledAt: iso(look.at), partial: look.partial },
        ...(look.partial ? { refused: look.refused } : {}),
        connections: found.map(connectionOf),
      };
    },
    "endue.traffic.destinations": async (args) => {
      const mine = asked(args);
      const found = (await destinations(time(args.since))).filter(({ owner }) => mine(owner));
      if (!args.run || !judged) return { destinations: busiest(found).map(destinationOf) };
      // A run's: each one usual or new for its project, as the rules judged it.
      const said = busiest(found).map((one) => ({ one, ...judged(one) }));
      return {
        ...(said.some(({ learning }) => learning) ? { learning: true } : {}),
        destinations: said.map(({ one, verdict }) => ({
          ...destinationOf(one),
          ...(verdict ? { verdict } : {}),
        })),
      };
    },
    "endue.traffic.clear": clear,
  };
}
