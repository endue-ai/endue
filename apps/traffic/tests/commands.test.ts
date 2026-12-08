// @vitest-environment jsdom
import { expect, it } from "vitest";
import { linux, macos, START } from "./fixtures";
import { computer, mount } from "./harness";

type Answer = { pid: number; remote: string; owner: { kind: string; runId?: string } };
const CONNECTIONS = "endue.traffic.connections";
const DESTINATIONS = "endue.traffic.destinations";

it("endue.traffic.connections answers now, filtered by owner, run or pid", async () => {
  for (const from of [macos, linux]) {
    const window = await mount({ computer: computer(from), hidden: true });
    const ask = async (args = {}) => window.invoke(CONNECTIONS, args);
    expect(window.spawned).toEqual([]);

    const all = await ask();
    expect(all).toMatchObject({ sampledAt: new Date(START).toISOString(), partial: false });
    const model = window.app.state.look?.connections ?? [];
    expect(model.length).toBeGreaterThan(5);
    expect(all.connections).toHaveLength(model.length);
    all.connections.forEach((one: Record<string, unknown>, at: number) => {
      const { pid, process, owner, remote, port, protocol, state, bytesIn, bytesOut } =
        model[at] ?? {};
      expect(one).toMatchObject({ pid, process, owner, remote, port, protocol, state });
      expect(one).toMatchObject({
        bytesIn,
        bytesOut,
        firstSeen: all.sampledAt,
        lastSeen: all.sampledAt,
      });
      // Two samples make a rate.
      expect(one).not.toHaveProperty("rateIn");
    });

    const rows: Answer[] = all.connections;
    for (const owner of new Set(rows.map((one) => one.owner.kind)))
      expect((await ask({ owner })).connections).toEqual(
        rows.filter((one) => one.owner.kind === owner),
      );
    const run = await ask({ run: from.run });
    expect(run.connections.map(({ remote }: Answer) => remote)).toEqual(["192.0.2.10"]);
    for (const pid of new Set(rows.map((one) => one.pid)))
      expect((await ask({ pid })).connections).toEqual(rows.filter((one) => one.pid === pid));
    expect((await ask({ run: "run-none" })).connections).toEqual([]);
    expect((await ask({ owner: "container" })).connections).toEqual([]);
    await expect(ask({ owner: "nobody" })).rejects.toThrow(/run, agent, terminal/);

    // All of it from one sample, and one more once that is older than the pace.
    expect(window.samples()).toEqual([0]);
    window.computer.connections = from.looks[1] ?? "";
    await window.pass(2_000);
    const later = await ask({ run: from.run });
    expect(window.samples()).toEqual([0, 2_000]);
    expect(later.sampledAt).toBe(new Date(START + 2_000).toISOString());
    expect(later.connections).toContainEqual(
      expect.objectContaining({ remote: "192.0.2.10", rateIn: 1000, rateOut: 200 }),
    );
    expect(window.shown()).toBe(0);
    window.close();
  }
});

it("endue.traffic.destinations for a run answers exactly its processes' destinations", async () => {
  for (const from of [macos, linux]) {
    const window = await mount({ computer: computer(from) });
    const ask = async (args = {}) => (await window.invoke(DESTINATIONS, args)).destinations;
    window.computer.connections = from.looks[1] ?? "";
    await window.pass(2_000);
    await window.pass(58_000, 1_000);
    window.computer.connections = from.looks[2] ?? "";
    await window.pass(4_000);
    const samples = window.samples().length;

    const found = await ask({ run: from.run });
    const seen = (minute: number) => new Date(START + minute * 60_000).toISOString();
    expect(found).toEqual([
      {
        ...{ owner: from.expected[0]?.[0]?.owner, address: "192.0.2.10", ports: [443] },
        ...{ bytesIn: 8000, bytesOut: 1000, firstSeen: seen(0), lastSeen: seen(1) },
      },
      {
        ...{ owner: from.expected[0]?.[0]?.owner, address: "198.51.100.80", ports: [80] },
        ...{ bytesIn: 700, bytesOut: 90, firstSeen: seen(0), lastSeen: expect.any(String) },
      },
    ]);

    // Each total is the sum of the journal's own lines.
    await window.unload();
    const lines = window.disk.lines().filter(({ owner }) => owner?.runId === from.run);
    for (const one of found)
      for (const way of ["bytesIn", "bytesOut"]) {
        const mine = lines.filter(({ address }) => address === one.address);
        expect(mine.reduce((sum, line) => sum + line[way], 0)).toBe(one[way]);
      }
    expect(new Set(lines.map(({ address }) => address)).size).toBe(2);

    const everyone = await ask();
    expect(everyone.length).toBeGreaterThan(found.length);
    const runs = await ask({ owner: "run" });
    expect(runs).toEqual(found);
    expect(await ask({ run: "run-none" })).toEqual([]);

    // From the second minute on there is only what moved in it.
    const since = new Date(START + 60_000).toISOString();
    const late = await ask({ run: from.run, since });
    const address = late.find((one: { address: string }) => one.address === "192.0.2.10");
    expect(address).toMatchObject({ bytesIn: 6000, bytesOut: 600, firstSeen: seen(1) });
    expect(await ask({ since: "2026-11-29T10:00:00Z" })).toEqual([]);
    await expect(ask({ since: "lately" })).rejects.toThrow(/2026/);
    expect(window.samples()).toHaveLength(samples);
  }
});
