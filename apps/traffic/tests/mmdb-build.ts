// Builds a small address database in the MaxMind DB format, for the tests only: made-up records for the
// documentation ranges (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 2001:db8::/32). No third
// party's data is committed; each test makes the file it reads.

type Value = string | number | boolean | Shared | Value[] | { [key: string]: Value };
export type Network = { network: string; record: Record<string, Value> };
export type Options = {
  recordSize?: 24 | 28 | 32;
  ipVersion?: 4 | 6;
  type?: string;
  description?: string;
  /** The build date, in milliseconds. */
  built?: number;
  languages?: string[];
  /** What the metadata says beyond the truth, for a test of a damaged file. */
  claims?: Record<string, Value>;
};

const MARKER = [0xab, 0xcd, 0xef, ...new TextEncoder().encode("MaxMind.com")];

/** A value the reader must follow a pointer to: it is written once in the data section. */
export class Shared {
  constructor(readonly value: Value) {}
}

function sizeBytes(type: number, size: number): number[] {
  const head = (low: number) => (type <= 7 ? [(type << 5) | low] : [low, type - 7]);
  if (size < 29) return head(size);
  if (size < 285) return [...head(29), size - 29];
  if (size < 65_821) return [...head(30), (size - 285) >> 8, (size - 285) & 255];
  const left = size - 65_821;
  return [...head(31), (left >> 16) & 255, (left >> 8) & 255, left & 255];
}

function uint(value: number, bytes: number) {
  const out: number[] = [];
  for (let at = bytes - 1; at >= 0; at--) out.push(Math.floor(value / 256 ** at) % 256);
  while (out.length > 0 && out[0] === 0) out.shift();
  return out;
}

export function pointer(to: number): number[] {
  if (to < 2048) return [0x20 | (to >> 8), to & 255];
  if (to < 526_336) {
    const v = to - 2048;
    return [0x20 | 0x08 | (v >> 16), (v >> 8) & 255, v & 255];
  }
  if (to < 526_336 + 2 ** 27) {
    const v = to - 526_336;
    return [0x20 | 0x10 | (v >> 24), (v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  return [0x38, ...[24, 16, 8, 0].map((shift) => (to >>> shift) & 255)];
}

/** A value's bytes; what is Shared is written by `share` and pointed at. */
function encode(value: Value, share: (value: Value) => number): number[] {
  if (value instanceof Shared) return pointer(share(value.value));
  if (typeof value === "string") {
    const bytes = [...new TextEncoder().encode(value)];
    return [...sizeBytes(2, bytes.length), ...bytes];
  }
  if (typeof value === "boolean") return sizeBytes(14, value ? 1 : 0);
  if (typeof value === "number") {
    if (Number.isInteger(value) && value >= 0 && value < 2 ** 32) {
      const bytes = uint(value, 4);
      return [...sizeBytes(value < 65_536 ? 5 : 6, bytes.length), ...bytes];
    }
    if (Number.isInteger(value) && value < 0 && value >= -(2 ** 31)) {
      const twos = value + 2 ** 32;
      return [...sizeBytes(8, 4), ...[24, 16, 8, 0].map((shift) => (twos >>> shift) & 255)];
    }
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, value);
    return [...sizeBytes(3, 8), ...new Uint8Array(view.buffer)];
  }
  if (Array.isArray(value))
    return [...sizeBytes(11, value.length), ...value.flatMap((item) => encode(item, share))];
  const pairs = Object.entries(value);
  return [
    ...sizeBytes(7, pairs.length),
    ...pairs.flatMap(([key, item]) => [...encode(key, share), ...encode(item, share)]),
  ];
}

/** An address's bits, from its text: IPv4 or IPv6 with `::`. */
function bitsOf(address: string): number[] {
  const bytes = address.includes(":") ? six(address) : address.split(".").map(Number);
  return bytes.flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((at) => (byte >> at) & 1));
}

function six(address: string): number[] {
  const [head = "", tail] = address.split("::");
  const groups = (part: string) => (part === "" ? [] : part.split(":").map((g) => parseInt(g, 16)));
  const [a, b] = [groups(head), tail === undefined ? [] : groups(tail)];
  const all = [...a, ...new Array(8 - a.length - b.length).fill(0), ...b];
  return all.flatMap((g) => [g >> 8, g & 255]);
}

type Node = { kids: [Kid, Kid] };
type Kid = Node | { data: number } | null;

/** The file's bytes, and how many of them are its tree. */
export function buildMmdb(
  networks: Network[],
  options: Options = {},
): Uint8Array & { treeBytes: number } {
  const {
    recordSize = 28,
    ipVersion = 6,
    type = "Test-City",
    languages = ["en", "ko", "de"],
  } = options;
  const data: number[] = [];
  const written = new Map<string, number>();
  const share = (value: Value) => {
    const key = JSON.stringify(value);
    const had = written.get(key);
    if (had !== undefined) return had;
    // What it points at is written first.
    const bytes = encode(value, share);
    const at = data.length;
    written.set(key, at);
    data.push(...bytes);
    return at;
  };
  const root: Node = { kids: [null, null] };
  for (const { network, record } of networks) {
    const [address = "", length = ""] = network.split("/");
    const four = !address.includes(":");
    const lead = four && ipVersion === 6 ? 96 : 0;
    const bits = [...new Array(lead).fill(0), ...bitsOf(address)].slice(0, lead + Number(length));
    const at = share(record);
    let node = root;
    bits.forEach((bit, depth) => {
      const kid = node.kids[bit as 0 | 1];
      if (depth === bits.length - 1) node.kids[bit as 0 | 1] = { data: at };
      else if (kid && "kids" in kid) node = kid;
      else {
        const made: Node = { kids: [kid, kid] };
        node.kids[bit as 0 | 1] = made;
        node = made;
      }
    });
  }
  // Number the nodes breadth first, the root first.
  const nodes: Node[] = [root];
  for (let at = 0; at < nodes.length; at++)
    for (const kid of nodes[at]?.kids ?? []) if (kid && "kids" in kid) nodes.push(kid);
  const count = nodes.length;
  const recordOf = (kid: Kid) =>
    kid === null ? count : "kids" in kid ? nodes.indexOf(kid) : count + 16 + kid.data;
  const tree = nodes.flatMap(({ kids }) => {
    const [l, r] = kids.map(recordOf) as [number, number];
    const b = (v: number, n: number) =>
      [...new Array(n)].map((_, i) => Math.floor(v / 256 ** (n - 1 - i)) % 256);
    if (recordSize === 24) return [...b(l, 3), ...b(r, 3)];
    if (recordSize === 32) return [...b(l, 4), ...b(r, 4)];
    const middle = (Math.floor(l / 2 ** 24) << 4) | Math.floor(r / 2 ** 24);
    return [...b(l % 2 ** 24, 3), middle, ...b(r % 2 ** 24, 3)];
  });
  const metadata = encode(
    {
      binary_format_major_version: 2,
      binary_format_minor_version: 0,
      build_epoch: Math.floor((options.built ?? Date.UTC(2026, 11, 1)) / 1000),
      database_type: type,
      description: { en: options.description ?? "A made-up database for Traffic's tests" },
      ip_version: ipVersion,
      languages,
      node_count: count,
      record_size: recordSize,
      ...options.claims,
    },
    () => {
      throw new Error("metadata has no pointers");
    },
  );
  const file = Uint8Array.from([
    ...tree,
    ...new Array(16).fill(0),
    ...data,
    ...MARKER,
    ...metadata,
  ]);
  return Object.assign(file, { treeBytes: tree.length });
}
