// Made-up databases of places for the tests, over the documentation ranges the connection fixtures use:
// one that holds places and networks, one that holds countries only, and one that holds networks only.

import { PLACES } from "./disk";
import { buildMmdb, type Network, type Options, Shared } from "./mmdb-build";

/** When the test databases were built: before the fixtures' looks. */
export const BUILT = Date.UTC(2026, 10, 1);

const country = (iso_code: string, en: string) => new Shared({ iso_code, names: { en } });
const network = (number: number, organisation: string) => ({
  autonomous_system_number: number,
  autonomous_system_organization: organisation,
});

export const FULL: Network[] = [
  {
    network: "192.0.2.0/24",
    record: {
      city: { names: { en: "Wellington", ko: "웰링턴", de: "Wellington" } },
      country: country("NZ", "New Zealand"),
      location: { latitude: -41.2865, longitude: 174.7762, accuracy_radius: 20 },
      subdivisions: [{ iso_code: "WGN", names: { en: "Wellington Region" } }],
      ...network(64500, "Example Net"),
    },
  },
  {
    network: "198.51.100.0/24",
    record: {
      city: { names: { en: "Tokyo", ko: "도쿄" } },
      country: country("JP", "Japan"),
      location: { latitude: 35.6895, longitude: 139.6917, accuracy_radius: 50 },
      ...network(64501, "Sample Cloud"),
    },
  },
  {
    network: "203.0.113.0/25",
    record: { country: country("DE", "Germany"), ...network(64502, "Test Transit") },
  },
  {
    network: "2001:db8::/48",
    record: {
      city: { names: { en: "Seoul", ko: "서울" } },
      country: country("KR", "South Korea"),
      location: { latitude: 37.5665, longitude: 126.978, accuracy_radius: 10 },
      ...network(64503, "Documentation Six"),
    },
  },
  { network: "2001:db8:1::/48", record: network(64504, "Only A Network") },
];

/** What the full file answers for each place's address, as Traffic reads it. */
export const ANSWERS = {
  "192.0.2.10": {
    ...{ country: "NZ", region: "Wellington Region", city: "Wellington" },
    ...{ lat: -41.2865, lon: 174.7762, accuracy: 20 },
    network: { number: 64500, organisation: "Example Net" },
  },
  "198.51.100.7": {
    ...{ country: "JP", city: "Tokyo", lat: 35.6895, lon: 139.6917, accuracy: 50 },
    network: { number: 64501, organisation: "Sample Cloud" },
  },
  "203.0.113.9": { country: "DE", network: { number: 64502, organisation: "Test Transit" } },
  "2001:db8::53": {
    ...{ country: "KR", city: "Seoul", lat: 37.5665, lon: 126.978, accuracy: 10 },
    network: { number: 64503, organisation: "Documentation Six" },
  },
};

export const COUNTRIES: Network[] = FULL.flatMap(({ network: range, record }) =>
  "country" in record ? [{ network: range, record: { country: record.country } }] : [],
);

export const NETWORKS: Network[] = FULL.map(({ network: range, record }) => ({
  network: range,
  record: {
    autonomous_system_number: record.autonomous_system_number,
    autonomous_system_organization: record.autonomous_system_organization,
  } as Network["record"],
}));

export const full = (options: Options = {}) =>
  buildMmdb(FULL, { type: "Test-City", built: BUILT, ...options });
export const countries = (options: Options = {}) =>
  buildMmdb(COUNTRIES, { type: "DBIP-Country-Lite", built: BUILT, ...options });
export const networks = (options: Options = {}) =>
  buildMmdb(NETWORKS, { type: "DBIP-ASN-Lite (compat=GeoLite2-ASN)", built: BUILT, ...options });

/**
 * A database put in the app's folder and in use, as a disk and a store hold it.
 * @returns the store's value
 */
export function inUse(
  disk: { bytes: Map<string, Uint8Array> },
  file = full(),
  more: {
    holds?: string[];
    built?: number;
    source?: string;
    attribution?: string;
    type?: string;
  } = {},
) {
  const holds = more.holds ?? ["places", "networks"];
  const path = `${PLACES}/${holds.join("-")}-2026-11-01.mmdb`;
  disk.bytes.set(path, file);
  const used = {
    ...{ path, holds, type: more.type ?? "Test-City", built: more.built ?? BUILT },
    ...{ description: "A made-up database for Traffic's tests", brought: "chosen" },
    ...(more.source ? { source: more.source } : {}),
    ...(more.attribution ? { attribution: more.attribution } : {}),
  };
  return { v: 1, ...Object.fromEntries(holds.map((kind) => [kind, used])) };
}
