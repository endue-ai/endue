// @vitest-environment jsdom
import { expect, it } from "vitest";
import { readerFor } from "../ui/readers.js";
import { linux, macos } from "./fixtures";
import { computer, mount } from "./harness";

function parsed(from: typeof macos) {
  const reader = readerFor(from.platform);
  if (reader === "unsupported") throw new Error(`no reader for ${from.platform}`);
  return from.looks.map((text) => reader.parse(text));
}

const row = (
  [process, pid]: [string | null, number | null],
  [protocol, state]: ["tcp" | "udp", string | null],
  [localAddress, localPort]: [string, number],
  [address, port]: [string, number],
  [bytesIn, bytesOut]: [number | null, number | null],
) => ({ pid, process, protocol, state, localAddress, localPort, address, port, bytesIn, bytesOut });

it("reads macOS's connection table", () => {
  const [first, second, third] = parsed(macos);
  const local = "10.0.0.20";
  const open: ["tcp", string] = ["tcp", "established"];
  const engine: [string, number] = ["Engine Helper", 730];
  expect(first).toEqual({
    refused: 0,
    rows: [
      row(["node", 602], open, [local, 50001], ["192.0.2.10", 443], [1000, 500]),
      row(["claude", 712], open, [local, 50002], ["198.51.100.7", 443], [5000, 2000]),
      row(
        ["python3.12", 621],
        open,
        ["2001:db8:0:1::20", 50003],
        ["2001:db8::53", 443],
        [300, 100],
      ),
      row(["python3.12", 621], open, ["127.0.0.1", 8000], ["127.0.0.1", 50010], [40, 40]),
      row(engine, open, [local, 50004], ["203.0.113.9", 8443], [10_000, 9000]),
      row(engine, ["udp", null], [local, 50005], ["203.0.113.9", 443], [2000, 800]),
      row(engine, ["udp", null], [local, 50011], ["10.0.0.1", 53], [120, 60]),
      row(engine, open, ["fe80::1", 50012], ["fe80::2", 7000], [10, 10]),
    ],
  });
  expect(second?.rows).toHaveLength(9);
  expect(second?.rows).toContainEqual(
    row(["make", 604], ["tcp", "timewait"], [local, 50006], ["198.51.100.80", 80], [700, 90]),
  );
  expect(third?.rows).toHaveLength(8);
  expect(third?.rows).toContainEqual(
    row(["claude", 712], ["tcp", "synsent"], [local, 50007], ["198.51.100.7", 8443], [100, 50]),
  );
  expect([second?.refused, third?.refused]).toEqual([0, 0]);
});

it("reads Linux's connection table", () => {
  const [first, second, third] = parsed(linux);
  const local = "10.0.0.20";
  const open: ["tcp", string] = ["tcp", "established"];
  const notes: [string, number] = ["notes-board", 1450];
  expect(first).toEqual({
    refused: 0,
    rows: [
      row(["node", 1202], open, [local, 50001], ["192.0.2.10", 443], [1000, 500]),
      row(["codex", 1102], open, [local, 50002], ["198.51.100.7", 443], [5000, 2000]),
      row(["python3", 1301], open, ["2001:db8:0:1::20", 50003], ["2001:db8::53", 443], [300, 100]),
      row(notes, open, [local, 50004], ["203.0.113.9", 8443], [10_000, 9000]),
      row(["python3", 1301], open, ["127.0.0.1", 8000], ["127.0.0.1", 50010], [40, 40]),
      // UDP's bytes are not counted: they are not known, which is not none.
      row(notes, ["udp", "established"], [local, 50011], ["10.0.0.1", 53], [null, null]),
      row(notes, open, [local, 50012], ["10.0.0.2", 7000], [10, 0]),
      row(notes, ["udp", "established"], [local, 50005], ["203.0.113.9", 443], [null, null]),
      row([null, null], open, [local, 50020], ["198.51.100.200", 443], [80, 70]),
    ],
  });
  expect(second?.rows).toContainEqual(
    row(["make", 1204], ["tcp", "closewait"], [local, 50006], ["198.51.100.80", 80], [700, 90]),
  );
  expect(third?.rows).toContainEqual(
    row(["codex", 1102], ["tcp", "synsent"], [local, 50007], ["198.51.100.7", 8443], [100, 50]),
  );
  expect([second?.refused, third?.refused]).toEqual([0, 0]);
});

it("answers unsupported where there is no reader", async () => {
  for (const platform of ["windows", "plan9", "", undefined])
    expect(readerFor(platform), platform).toBe("unsupported");
  for (const platform of ["windows", "plan9"]) {
    const window = await mount({ computer: computer(macos, { platform }) });
    await window.pass(20_000, 1_000);
    await expect(window.invoke("endue.traffic.connections")).rejects.toThrow(/macOS and Linux/);
    await expect(window.invoke("endue.traffic.destinations")).rejects.toThrow(/macOS and Linux/);
    expect(window.spawned, platform).toEqual([]);
    window.close();
  }
});

it("marks a sample partial when the OS refused part of the table", async () => {
  const cut = `${macos.looks[0]}${macos.looks[1]?.split("\n").at(-2)?.slice(0, 30)}\n`;
  const complaints = "not permitted\nno such source\n";
  for (const [from, more, refused] of [
    [macos, { connections: cut }, 1],
    [macos, { complaints }, 2],
    [macos, { code: 1 }, 1],
    [linux, { connections: `${linux.looks[0]}tcp   ESTAB 0\n` }, 1],
    [linux, { complaints }, 2],
  ] as const) {
    const whole = await mount({ computer: computer(from) });
    const rows = whole.app.state.look?.all.map(({ id }) => id);
    expect(whole.app.state.look).toMatchObject({ partial: false, refused: 0 });
    expect(rows?.length).toBeGreaterThan(7);
    whole.close();

    const window = await mount({ computer: computer(from, more) });
    expect(window.app.state.look).toMatchObject({ partial: true, refused });
    expect(window.app.state.look?.all.map(({ id }) => id)).toEqual(rows);
    const answer = await window.invoke("endue.traffic.connections");
    expect(answer).toMatchObject({ partial: true, refused });
    window.close();
  }
});
