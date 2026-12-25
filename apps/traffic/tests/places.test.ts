import { expect, it } from "vitest";
import { createPlaces, NOT_LOOKED_UP } from "../ui/places.js";
import { check, fileSource } from "../ui/places-files.js";
import { createDisk, PLACES } from "./disk";
import { buildMmdb } from "./mmdb-build";
import { ANSWERS, FULL, full } from "./places-fixtures";

const READ = { permission: "fs:read", paths: ["~/.endue/traffic/**"] };
const PATH = `${PLACES}/places-networks-2026-11-01.mmdb`;

/** A database on the disk, opened as the app opens it, with every call of the bridge written down. */
async function opened(file: Uint8Array = full()) {
  const disk = createDisk();
  disk.bytes.set(PATH, file);
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const bridge = {
    call(method: string, params: Record<string, unknown>) {
      calls.push({ method, params });
      return disk.call(method, params);
    },
  };
  const checked = await check(await fileSource(bridge, PATH, READ));
  if (!("db" in checked)) throw new Error(`refused: ${checked.refused}`);
  const entered: string[] = [];
  const db = {
    lookup(address: number[]) {
      entered.push(address.join("."));
      return checked.db.lookup(address);
    },
  };
  calls.length = 0;
  return { disk, calls, db, entered };
}

/** Many addresses outside, of the documentation ranges. */
function addresses(count: number) {
  const out: string[] = [];
  for (const first of ["192.0.2", "198.51.100", "203.0.113"])
    for (let at = 0; at < 256 && out.length < count; at++) out.push(`${first}.${at}`);
  for (let at = 1; out.length < count; at++) out.push(`2001:db8:5::${at.toString(16)}`);
  return out;
}

/** A file larger than what one read brings: a network for each of 3,000 addresses besides the places. */
const large = () =>
  buildMmdb([
    ...FULL,
    ...Array.from({ length: 3_000 }, (_, at) => ({
      network: `2001:db8:5::${(at + 1).toString(16)}/128`,
      record: {
        autonomous_system_number: 65_000 + (at % 500),
        autonomous_system_organization: `Net ${at % 500}`,
      },
    })),
  ]);

it("placing 1,000 addresses makes no bridge call but ranged reads of the file", async () => {
  const { calls, db } = await opened(large());
  const places = createPlaces({ language: () => "en" });
  places.use({ places: db as never, networks: db as never });
  const answers = await Promise.all(addresses(1_000).map(places.lookup));
  expect(answers.filter((one) => one && one !== NOT_LOOKED_UP).length).toBeGreaterThan(500);
  expect(await places.lookup("192.0.2.10")).toEqual(ANSWERS["192.0.2.10"]);
  expect(calls.length).toBeGreaterThan(0);
  for (const { method, params } of calls) {
    expect(method).toBe("fs.read");
    expect(params).toMatchObject({
      path: PATH,
      offset: expect.any(Number),
      length: expect.any(Number),
    });
    expect(params.length).toBeGreaterThan(0);
  }
});

it("private, loopback, link-local, multicast and reserved addresses are not looked up", async () => {
  const { calls, db, entered } = await opened();
  const places = createPlaces({ language: () => "en" });
  places.use({ places: db as never, networks: db as never });
  const reserved = [
    ...[
      "0.1.2.3",
      "10.1.2.3",
      "100.64.0.9",
      "127.0.0.1",
      "169.254.1.1",
      "172.16.5.4",
      "172.31.255.255",
    ],
    ...["192.168.1.20", "224.0.0.251", "239.255.255.250", "240.0.0.1", "255.255.255.255"],
    ...["::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::fb", "::ffff:10.0.0.1"],
  ];
  for (const address of reserved) {
    expect(await places.lookup(address), address).toBe(NOT_LOOKED_UP);
    expect(places.known(address), address).toBe(NOT_LOOKED_UP);
  }
  expect(entered).toEqual([]);
  expect(calls).toEqual([]);
});

it("100,000 lookups of 5,000 addresses read the file once per address", async () => {
  const { db, entered } = await opened();
  const places = createPlaces({ language: () => "en" });
  places.use({ places: db as never, networks: db as never });
  const distinct = addresses(5_000);
  const asked = [];
  for (let at = 0; at < 100_000; at++)
    asked.push(places.lookup(distinct[(at * 7919) % 5_000] ?? ""));
  await Promise.all(asked);
  expect(entered).toHaveLength(5_000);
  expect(new Set(entered).size).toBe(5_000);
  // Asked again, they are known now.
  expect(places.known("192.0.2.10")).toEqual(ANSWERS["192.0.2.10"]);
  expect(entered).toHaveLength(5_000);

  // Another file in use: what was looked up is forgotten, and read again.
  places.use({ places: db as never, networks: db as never });
  expect(places.known("192.0.2.10")).toBeUndefined();
  expect(await places.lookup("192.0.2.10")).toEqual(ANSWERS["192.0.2.10"]);
  expect(entered).toHaveLength(5_001);
});

it("without a file every destination is Unplaced and nothing is read", async () => {
  const { calls, entered } = await opened();
  const places = createPlaces({ language: () => "en" });
  for (const address of Object.keys(ANSWERS)) {
    expect(places.known(address)).toBeNull();
    expect(await places.lookup(address)).toBeNull();
  }
  expect(places.has()).toEqual({ places: false, networks: false });
  expect(entered).toEqual([]);
  expect(calls).toEqual([]);
});
