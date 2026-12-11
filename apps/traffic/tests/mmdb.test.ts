import { expect, it } from "vitest";
import { openMmdb } from "../ui/mmdb.js";
import { placeOf } from "../ui/places.js";
import { check, memorySource } from "../ui/places-files.js";
import { addressBytes } from "../ui/zones.js";
import { buildMmdb } from "./mmdb-build";
import { ANSWERS, BUILT, countries, FULL, full, networks } from "./places-fixtures";

async function open(file: Uint8Array) {
  const opened = await openMmdb(memorySource(file));
  if (!("db" in opened)) throw new Error(`refused: ${opened.refused}`);
  return opened.db;
}

const answer = async (db: Awaited<ReturnType<typeof open>>, address: string) => {
  const record = await db.lookup(addressBytes(address) ?? []);
  return placeOf(record, record, "en");
};

it("answers the record of an IPv4 and an IPv6 address", async () => {
  for (const recordSize of [24, 28, 32] as const) {
    const db = await open(full({ recordSize }));
    for (const [address, expected] of Object.entries(ANSWERS))
      expect(await answer(db, address), `${address} at ${recordSize} bits`).toEqual(expected);
    // The middle and each end of a range.
    const wellington = ANSWERS["192.0.2.10"];
    for (const address of ["192.0.2.0", "192.0.2.128", "192.0.2.255", "::ffff:192.0.2.77"])
      expect(await answer(db, address), address).toEqual(wellington);
    const seoul = ANSWERS["2001:db8::53"];
    for (const address of [
      "2001:db8::",
      "2001:db8:0:8000::1",
      "2001:db8:0:ffff:ffff:ffff:ffff:ffff",
    ])
      expect(await answer(db, address), address).toEqual(seoul);
    // A name in the language asked for, when the file has it.
    const record = await db.lookup(addressBytes("192.0.2.10") ?? []);
    expect(placeOf(record, record, "ko")).toMatchObject({
      city: "웰링턴",
      region: "Wellington Region",
    });
  }
  // A tree of IPv4 addresses alone holds no IPv6 address.
  const four = await open(buildMmdb(FULL.slice(0, 3), { ipVersion: 4 }));
  expect(await answer(four, "198.51.100.200")).toEqual(ANSWERS["198.51.100.7"]);
  expect(await four.lookup(addressBytes("2001:db8::53") ?? [])).toBeNull();
});

it("answers no record for an address the file does not hold", async () => {
  const db = await open(full());
  for (const address of ["203.0.113.200", "2001:db8:ffff::1", "198.51.101.1", "8.8.8.8"])
    expect(await db.lookup(addressBytes(address) ?? []), address).toBeNull();
});

it("gives a field only when the file holds it", async () => {
  const db = await open(countries());
  expect(await answer(db, "192.0.2.10")).toEqual({ country: "NZ" });
  expect(await answer(db, "2001:db8::53")).toEqual({ country: "KR" });
  // Nothing empty or zero stands for what the file does not hold.
  const only = await open(networks());
  expect(await answer(only, "198.51.100.7")).toEqual({
    network: { number: 64501, organisation: "Sample Cloud" },
  });
  expect(await answer(only, "2001:db8:1::9")).toEqual({
    network: { number: 64504, organisation: "Only A Network" },
  });
});

it("reads the build date and what the file holds from its metadata", async () => {
  const db = await open(full());
  expect(db.metadata).toEqual({
    ...{ type: "Test-City", built: BUILT, description: "A made-up database for Traffic's tests" },
    ...{ languages: ["en", "ko", "de"], ipVersion: 6, recordSize: 28 },
    nodeCount: expect.any(Number),
  });
  const holds = async (file: Uint8Array) => {
    const checked = await check(memorySource(file));
    return "holds" in checked ? checked.holds : checked.refused;
  };
  expect(await holds(full())).toEqual(["places", "networks"]);
  expect(await holds(countries())).toEqual(["places"]);
  expect(await holds(networks())).toEqual(["networks"]);
  expect(await holds(buildMmdb([{ network: "192.0.2.0/24", record: { colour: "blue" } }]))).toBe(
    "empty",
  );
});

it("refuses a file whose metadata is damaged", async () => {
  const good = full();
  const refusal = async (file: Uint8Array) => {
    const opened = await openMmdb(memorySource(file));
    return "refused" in opened ? opened.refused : "opened";
  };
  // No metadata marker.
  const unmarked = good.slice();
  const marker = good.lastIndexOf(0xab);
  unmarked[marker] = 0;
  expect(await refusal(unmarked)).toBe("noMetadata");
  // The search tree cut off: the file ends inside it, with the metadata after.
  const tail = good.subarray(marker);
  const cut = Uint8Array.from([...good.subarray(0, Math.floor(good.treeBytes / 2)), ...tail]);
  expect(await refusal(cut)).toBe("cut");
  // A record size no database uses.
  expect(await refusal(full({ claims: { record_size: 20 } }))).toBe("recordSize");
  expect(await refusal(full({ claims: { binary_format_major_version: 3 } }))).toBe("metadata");
  // Not a database at all, and no file at all.
  expect(await refusal(new TextEncoder().encode("<html>Not found</html>"))).toBe("noMetadata");
  expect(await refusal(new Uint8Array())).toBe("noMetadata");
  // A source that cannot be read is refused too, never thrown.
  const broken = { size: 100, read: () => Promise.reject(new Error("gone")) };
  await expect(openMmdb(broken)).resolves.toEqual({ refused: "unreadable" });
  expect(await refusal(good)).toBe("opened");
});
