import { expect, it } from "vitest";
import { createJournal } from "../ui/journal.js";
import { createModel } from "../ui/model.js";
import { linux, macos, otherUsers, START } from "./fixtures";
import { createDisk, fakeClock, threeLooks } from "./harness";

const row = (more: object = {}) => ({
  ...{ pid: 602, process: "node", protocol: "tcp" as const, state: "established" },
  ...{ localAddress: "10.0.0.20", localPort: 50001, address: "192.0.2.10", port: 443 },
  ...{ bytesIn: 1000, bytesOut: 500, ...more },
});
const owners = new Map([[602, { kind: "app" as const, name: "Engine" }]]);

/** The looks at rows, at each time, and the journal of them. */
async function looking(...looks: Array<[at: number, rows: ReturnType<typeof row>[]]>) {
  const [model, disk, clock] = [createModel(), createDisk(), fakeClock()];
  const journal = createJournal({ bridge: disk, clock, keep: () => 24, log: () => {} });
  const taken = looks.map(([at, rows]) => model.take({ at: START + at, rows, refused: 0, owners }));
  for (const look of taken) journal.add(look);
  await journal.save();
  return { looks: taken, journal, lines: disk.lines().filter(({ address }) => address) };
}

it("yields the expected connections, bytes and owners over three samples", async () => {
  for (const from of [macos, linux]) {
    const looks = await threeLooks(from);
    looks.forEach((look, at) => {
      const outside = look.connections.filter(({ zone }) => zone === "outside");
      const found = outside.map(
        ({ pid, process, owner, remote, port, protocol, movedIn, movedOut }) => ({
          ...{ pid, process, owner, remote, port, protocol, movedIn, movedOut },
        }),
      );
      const others = from === linux ? [otherUsers(0)] : [];
      const expected = [...(from.expected[at] ?? []), ...others];
      expect(found, `${from.platform}, look ${at + 1}`).toHaveLength(expected.length);
      expect(found).toEqual(expect.arrayContaining(expected));
      expect(look.partial).toBe(false);
    });
    // One of each: a desk run, an agent started outside the desk, a terminal, an app.
    const kinds = looks[0]?.connections.map(({ owner }) => owner.kind);
    expect(kinds).toEqual(expect.arrayContaining(["run", "agent", "terminal", "app"]));
  }
});

it("a rate is the counter difference over the time between two samples", async () => {
  const [first, second, third] = await threeLooks(macos);
  const of = (look: typeof first) => look?.connections.find(({ pid }) => pid === 602);
  expect(of(first)).toMatchObject({ bytesIn: 1000, bytesOut: 500, rateIn: null, rateOut: null });
  // 2,000 and 400 bytes in 2 seconds, then 6,000 and 600 in 3.
  expect(of(second)).toMatchObject({ bytesIn: 3000, bytesOut: 900, rateIn: 1000, rateOut: 200 });
  expect(of(third)).toMatchObject({ bytesIn: 9000, bytesOut: 1500, rateIn: 2000, rateOut: 200 });
  // One that came later has none in its own first sample either.
  const late = second?.connections.find(({ process }) => process === "make");
  expect(late).toMatchObject({ bytesIn: 700, rateIn: null, rateOut: null });
});

it("a connection seen in one sample only is journaled with its bytes", async () => {
  const brief = row({
    localPort: 50006,
    address: "198.51.100.80",
    port: 80,
    bytesIn: 700,
    bytesOut: 90,
  });
  const { lines } = await looking([0, [row()]], [2_000, [row(), brief]], [4_000, [row()]]);
  expect(lines.filter(({ address }) => address === "198.51.100.80")).toEqual([
    {
      ...{ v: 1, minute: "2026-11-29T09:00Z", owner: { kind: "app", name: "Engine" } },
      ...{ address: "198.51.100.80", ports: [80], bytesIn: 700, bytesOut: 90, connections: 1 },
    },
  ]);

  // One a sample missed was not gone: all it ever carried does not count again.
  const missed = await looking([0, [row()]], [2_000, []], [4_000, [row({ bytesIn: 1200 })]]);
  expect(missed.lines).toMatchObject([{ bytesIn: 200, bytesOut: 0, connections: 1 }]);
});

it("a counter that went backwards starts a new connection and adds nothing negative", async () => {
  const { looks, lines } = await looking(
    [0, [row({ bytesIn: 9000, bytesOut: 800 })]],
    [2_000, [row({ bytesIn: 9500, bytesOut: 900 })]],
    [4_000, [row({ bytesIn: 300, bytesOut: 950 })]],
    [6_000, [row({ bytesIn: 400, bytesOut: 950 })]],
  );
  const [first, second, replaced, after] = looks.map((look) => look.connections[0]);
  expect(second).toMatchObject({ id: first?.id, firstSeen: START, movedIn: 500, movedOut: 100 });
  expect(replaced).toMatchObject({ firstSeen: START + 4_000, movedIn: 300, movedOut: 950 });
  expect(replaced).toMatchObject({ rateIn: null, rateOut: null });
  expect(replaced?.id).not.toBe(first?.id);
  expect(after).toMatchObject({ id: replaced?.id, movedIn: 100, movedOut: 0 });
  expect(lines).toMatchObject([{ bytesIn: 900, bytesOut: 1050, connections: 2 }]);
  for (const one of looks.flatMap((look) => look.connections))
    for (const value of [one.movedIn, one.movedOut, one.rateIn, one.rateOut])
      expect(value ?? 0).toBeGreaterThanOrEqual(0);
});
