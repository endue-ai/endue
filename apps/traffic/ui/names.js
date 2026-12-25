// The names the system finds for addresses, once the person lets it look them up. The connections
// themselves are always read by number: a name hides the address that says where one goes.
import { isAddress, zoneOf } from "./zones.js";

/** How often an address is looked up that gets no name. */
const TRIES = 2;

/** @typedef {import("./readers.js").Row} Row */

/** What a connection has in both readings, with and without names. */
const lineOf = (/** @type {Row} */ row) =>
  `${row.pid} ${row.protocol} ${row.localPort} ${row.port}`;

export function createNames() {
  /** By address. @type {Map<string, { name: string | undefined, tries: number }>} */
  const known = new Map();

  const nameless = (/** @type {Row[]} */ rows) =>
    rows.filter(({ address }) => {
      const { name, tries = 0 } = known.get(address) ?? {};
      return zoneOf(address) === "outside" && !name && tries < TRIES;
    });

  return {
    /** Whether looking names up may find one more. */
    wanted: (/** @type {Row[]} */ rows) => nameless(rows).length > 0,
    /** @param {Row[]} rows as they were read by number @param {Row[]} named the same with names */
    learn(rows, named) {
      const found = new Map(named.map((row) => [lineOf(row), row.address]));
      const lines = rows.map(lineOf);
      for (const row of nameless(rows)) {
        const line = lineOf(row);
        const alone = lines.indexOf(line) === lines.lastIndexOf(line);
        const name = alone ? found.get(line) : undefined;
        const tries = (known.get(row.address)?.tries ?? 0) + 1;
        known.set(row.address, { name: name && !isAddress(name) ? name : undefined, tries });
      }
    },
    /** Rows with the names that are known. */
    on: (/** @type {Row[]} */ rows) =>
      rows.map((row) => {
        const name = known.get(row.address)?.name;
        return name ? { ...row, name } : row;
      }),
    clear: () => known.clear(),
  };
}
