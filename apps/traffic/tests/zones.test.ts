import { expect, it } from "vitest";
import { createJournal } from "../ui/journal.js";
import { createModel } from "../ui/model.js";
import { plainAddress, zoneOf } from "../ui/zones.js";
import { START } from "./fixtures";
import { createDisk, fakeClock } from "./harness";

const COMPUTER = ["127.0.0.1", "127.255.255.254", "::1", "::ffff:127.0.0.1", "0:0:0:0:0:0:0:1"];
const NETWORK = [
  ...["10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.0.1", "169.254.1.1"],
  ...["100.64.0.1", "100.127.255.255", "fc00::1", "fdff::1", "fe80::1", "febf::1", "FE80::1%en0"],
  ...["224.0.0.251", "239.255.255.250", "255.255.255.255", "ff02::fb"],
  ...["::ffff:10.0.0.1", "::ffff:192.168.1.1", "::FFFF:a00:1"],
];
const OUTSIDE = [
  ...["192.0.2.1", "198.51.100.1", "203.0.113.1", "2001:db8::1", "::ffff:192.0.2.1"],
  // Just past a range.
  ...["9.255.255.255", "11.0.0.0", "126.255.255.255", "128.0.0.0", "172.15.255.255", "172.32.0.0"],
  ...["192.167.255.255", "192.169.0.0", "100.63.255.255", "100.128.0.0", "169.253.255.255"],
  ...["fbff::1", "fe7f::1", "fec0::1", "::2"],
];

/** A look at one connection to each end, each held by its owner's process. */
function lookAt(ends: Array<{ address: string; port?: number; pid?: number }>) {
  const rows = ends.map(({ address, port = 443, pid = 1 }, at) => ({
    ...{ pid, process: "worker", protocol: "tcp" as const, state: "established" },
    ...{ localAddress: "10.0.0.20", localPort: 50_000 + at, address: plainAddress(address), port },
    ...{ bytesIn: 10, bytesOut: 10 },
  }));
  const owners = new Map([
    [1, { kind: "app" as const, name: "Engine" }],
    [2, { kind: "run" as const, runId: "run-7", agent: "claude" }],
    // A run by another process of it.
    [3, { kind: "run" as const, runId: "run-7", agent: "claude" }],
  ]);
  return createModel().take({ at: START, rows, refused: 0, owners });
}

async function journalOf(look: ReturnType<typeof lookAt>) {
  const disk = createDisk();
  const journal = createJournal({
    ...{ bridge: disk, clock: fakeClock(), keep: () => 24, log: () => {} },
  });
  journal.add(look);
  await journal.save();
  return { destinations: journal.destinations(), lines: disk.lines() };
}

it("loopback and private ranges are two counted rows and never destinations", async () => {
  for (const address of COMPUTER) expect(zoneOf(plainAddress(address)), address).toBe("computer");
  for (const address of NETWORK) expect(zoneOf(plainAddress(address)), address).toBe("network");
  for (const address of OUTSIDE) expect(zoneOf(plainAddress(address)), address).toBe("outside");

  const inside = [...COMPUTER, ...NETWORK].map((address) => ({ address }));
  const look = lookAt(inside);
  expect(look.counts).toEqual({ computer: COMPUTER.length, network: NETWORK.length });
  expect(look.connections.map(({ zone }) => zone)).toEqual(NETWORK.map(() => "network"));

  const { destinations, lines } = await journalOf(look);
  expect(destinations).toEqual([]);
  expect(lines).toEqual([
    { v: 1, minute: "2026-11-29T09:00Z", zone: "computer", connections: COMPUTER.length },
    { v: 1, minute: "2026-11-29T09:00Z", zone: "network", connections: NETWORK.length },
  ]);

  // Beside one that is outside, it alone has an address.
  const mixed = await journalOf(lookAt([...inside, { address: "::ffff:192.0.2.1" }]));
  expect(mixed.destinations.map(({ address }) => address)).toEqual(["192.0.2.1"]);
  expect(mixed.lines.flatMap(({ address }) => address ?? [])).toEqual(["192.0.2.1"]);
});

it("a destination is a remote address with its ports, grouped per owner", async () => {
  const { destinations } = await journalOf(
    lookAt([
      { address: "192.0.2.1", port: 8443, pid: 1 },
      { address: "192.0.2.1", port: 443, pid: 1 },
      { address: "192.0.2.1", port: 443, pid: 2 },
      { address: "192.0.2.1", port: 443, pid: 3 },
      { address: "192.0.2.2", port: 443, pid: 2 },
    ]),
  );
  const found = destinations.map(({ owner, address, ports }) => [owner.kind, address, ports]);
  expect(found).toEqual([
    ["app", "192.0.2.1", [443, 8443]],
    ["run", "192.0.2.1", [443]],
    ["run", "192.0.2.2", [443]],
  ]);
});
