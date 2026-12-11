// Where an address is: on this computer, on its own network, or outside. Judged on the address alone.

/** @typedef {"computer" | "network" | "outside"} Zone */

/**
 * Each range that is not outside: the zone, the range's first address, and how many of its bits count.
 * @type {Array<[Zone, string, number]>}
 */
const RANGES = [
  ["computer", "127.0.0.0", 8],
  ["computer", "::1", 128],
  ["network", "10.0.0.0", 8],
  ["network", "172.16.0.0", 12],
  ["network", "192.168.0.0", 16],
  ["network", "169.254.0.0", 16],
  ["network", "100.64.0.0", 10],
  ["network", "fc00::", 7],
  ["network", "fe80::", 10],
  // Multicast and broadcast.
  ["network", "224.0.0.0", 4],
  ["network", "255.255.255.255", 32],
  ["network", "ff00::", 8],
];

/** An IPv4 address's four bytes, or null. */
function four(/** @type {string} */ text) {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text)) return null;
  const bytes = text.split(".").map(Number);
  return bytes.every((byte) => byte < 256) ? bytes : null;
}

/** An IPv6 address's sixteen bytes, or null. */
function sixteen(/** @type {string} */ text) {
  const [, head, tail] = /^(.*:)([\d.]+\.\d+)$/.exec(text) ?? [];
  const last = tail === undefined ? [] : four(tail);
  if (!last) return null;
  const halves = (head === undefined ? text : head.replace(/([^:]):$/, "$1")).split("::");
  const groups = halves.map((half) => (half === "" ? [] : half.split(":")));
  if (halves.length > 2 || !groups.flat().every((one) => /^[\da-f]{1,4}$/i.test(one))) return null;
  const bytes = groups.map((half) =>
    half.flatMap((one) => [Number.parseInt(one, 16) >> 8, Number.parseInt(one, 16) & 255]),
  );
  const missing = 16 - bytes.flat().length - last.length;
  if (halves.length === 1 ? missing !== 0 : missing < 2) return null;
  return [...(bytes[0] ?? []), ...new Array(missing).fill(0), ...(bytes[1] ?? []), ...last];
}

/** An address's bytes: an IPv4-mapped one's are its IPv4 address's. Null when it is no address. */
function bytesOf(/** @type {string} */ address) {
  const bytes = four(address) ?? sixteen(address);
  const mapped =
    bytes?.length === 16 && bytes.slice(0, 12).join() === "0,0,0,0,0,0,0,0,0,0,255,255";
  return mapped ? bytes.slice(12) : bytes;
}

const KNOWN = RANGES.map(([zone, first, bits]) => ({ zone, bits, first: bytesOf(first) ?? [] }));

/** Whether an address is in a range: the bits that count are the same. */
const inside = (
  /** @type {number[]} */ bytes,
  /** @type {{ first: number[], bits: number }} */ { first, bits },
) =>
  bytes.length === first.length &&
  first.every((byte, at) => {
    const counted = Math.min(8, Math.max(0, bits - at * 8));
    const mask = 256 - 2 ** (8 - counted);
    return (byte & mask) === ((bytes[at] ?? 0) & mask);
  });

/** An address's bytes, 4 or 16, an IPv4-mapped one's its IPv4 address's; null when it is no address. */
export const addressBytes = bytesOf;

/**
 * Whether an address is in one of some ranges, each its first address and how many of its bits count.
 * @param {string} address @param {Array<[string, number]>} ranges
 */
export function inAny(address, ranges) {
  const bytes = bytesOf(address);
  return (
    bytes !== null &&
    ranges.some(([first, bits]) => inside(bytes, { first: bytesOf(first) ?? [], bits }))
  );
}

/** Whether a text is an address. */
export const isAddress = (/** @type {string} */ text) => bytesOf(text) !== null;

/** The zone an address is in. @param {string} address @returns {Zone} */
export function zoneOf(address) {
  const bytes = bytesOf(address);
  return (bytes && KNOWN.find((range) => inside(bytes, range))?.zone) ?? "outside";
}

/**
 * An address as it is kept: without brackets or its interface (`fe80::1%en0`), and an IPv4-mapped
 * one as the IPv4 address it is.
 * @param {string} text
 */
export function plainAddress(text) {
  const address = text.replace(/[[\]]/g, "").replace(/%.*$/, "").toLowerCase();
  const bytes = address.includes(":") ? bytesOf(address) : null;
  return bytes?.length === 4 ? bytes.join(".") : address;
}
