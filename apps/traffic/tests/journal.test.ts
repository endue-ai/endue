// @vitest-environment jsdom
import { expect, it } from "vitest";
import { CAP, createJournal, hoursOf } from "../ui/journal.js";
import { createModel } from "../ui/model.js";
import { START } from "./fixtures";
import { createDisk, type Disk, fakeClock, JOURNAL, mount } from "./harness";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const run = { kind: "run" as const, runId: "run-7", agent: "claude" };
const engine = { kind: "app" as const, name: "Engine" };
const owners = new Map<number, object>([
  [1, run],
  [2, engine],
]);

const row = (
  pid: number,
  address: string,
  bytesIn: number,
  bytesOut: number,
  localPort = 50_001,
) => ({
  ...{ pid, process: "worker", protocol: "tcp" as const, state: "established", bytesIn, bytesOut },
  ...{ localAddress: "10.0.0.20", localPort, address, port: 443 },
});

/** A journal on a folder, and what looks at some rows put in it. */
function open(disk: Disk, keep = 24) {
  const clock = fakeClock();
  const journal = createJournal({ bridge: disk, clock, keep: () => keep, log: () => {} });
  const model = createModel();
  const look = (at: number, ...rows: ReturnType<typeof row>[]) => {
    clock.advance(START + at - clock.now());
    const taken = model.take({ at: START + at, rows, refused: 0, owners: owners as never });
    return journal.add(taken);
  };
  // What there was before the first look is nobody's.
  return { journal, look, clock };
}

/** An hour's file name and a line of its first minute. */
function hour(at: number) {
  const time = new Date(at).toISOString();
  const line = { v: 1, minute: `${time.slice(0, 13)}:00Z`, owner: engine, address: "192.0.2.10" };
  const rest = { ports: [443], bytesIn: 10, bytesOut: 5, connections: 1 };
  return [`${JOURNAL}/${time.slice(0, 13)}.jsonl`, JSON.stringify({ ...line, ...rest })] as const;
}

it("keeps a line per minute, owner and destination with bytes each way and the count of connections", async () => {
  const disk = createDisk();
  const { journal, look } = open(disk);
  look(0);
  look(2_000, row(1, "192.0.2.10", 100, 10), row(1, "192.0.2.10", 5, 1, 50_002));
  look(4_000, row(1, "192.0.2.10", 150, 30), row(2, "192.0.2.10", 7, 7, 50_003));
  expect(look(MINUTE, row(1, "192.0.2.10", 190, 30), row(2, "203.0.113.9", 1, 2, 50_004))).toBe(
    true,
  );
  // What is under way counts before it is written.
  expect(journal.destinations()).toHaveLength(3);
  await journal.save();

  const [first, second] = ["2026-11-29T09:00Z", "2026-11-29T09:01Z"];
  const at = { v: 1, address: "192.0.2.10", ports: [443] };
  expect(disk.hours()).toEqual(["2026-11-29T09"]);
  expect(disk.lines()).toEqual([
    { v: 1, minute: first, zone: "computer", connections: 0 },
    { v: 1, minute: first, zone: "network", connections: 0 },
    { ...at, minute: first, owner: run, bytesIn: 155, bytesOut: 31, connections: 2 },
    { ...at, minute: first, owner: engine, bytesIn: 7, bytesOut: 7, connections: 1 },
    { v: 1, minute: second, zone: "computer", connections: 0 },
    { v: 1, minute: second, zone: "network", connections: 0 },
    { ...at, minute: second, owner: run, bytesIn: 40, bytesOut: 0, connections: 1 },
    {
      ...{ v: 1, minute: second, owner: engine, address: "203.0.113.9", ports: [443] },
      ...{ bytesIn: 1, bytesOut: 2, connections: 1 },
    },
  ]);
  expect(journal.destinations()).toHaveLength(3);
  expect(journal.destinations()[0]).toMatchObject({
    ...{ owner: run, address: "192.0.2.10", ports: [443], bytesIn: 195, bytesOut: 31 },
    ...{ firstSeen: START, lastSeen: START + MINUTE },
  });
});

it("never exceeds its cap and drops the oldest minutes first", async () => {
  const disk = createDisk();
  const { journal, clock } = open(disk, 168);
  const model = createModel();
  // A long title makes a long line: 200 of them every ten minutes of 18 hours are some 26 MiB.
  const tab = { kind: "terminal" as const, session: "t-1", title: "x".repeat(1000) };
  const rows = Array.from({ length: 200 }, (_, at) =>
    row(3, `2001:db8::${at + 1}`, 1, 1, 40_000 + at),
  );
  const minutes: string[] = [];
  for (let at = 0; at < 18 * 6; at += 1) {
    const now = START + at * 10 * MINUTE;
    clock.advance(now - clock.now());
    minutes.push(new Date(now).toISOString().slice(0, 16));
    journal.add(model.take({ at: now, rows, refused: 0, owners: new Map([[3, tab]]) }));
    await journal.save();
    expect(disk.size()).toBeLessThanOrEqual(CAP);
  }
  expect(CAP).toBe(20 * 1024 * 1024);
  expect(disk.size()).toBeGreaterThan(CAP / 2);
  const left = [...new Set(disk.lines().map(({ minute }) => minute.slice(0, 16)))];
  expect(left.length).toBeLessThan(minutes.length);
  expect(left).toEqual(minutes.slice(-left.length));
  // What it dropped is in the Trash, and is in no answer.
  expect(disk.trash.size + disk.hours().length).toBe(18);
  const oldest = Date.parse(`${left[0]}Z`);
  expect(Math.min(...journal.destinations().map(({ firstSeen }) => firstSeen))).toBe(oldest);

  // A folder that is already past it loses its oldest hours when it is read.
  const full = createDisk();
  for (let at = 0; at < 5; at += 1) {
    const [name, line] = hour(START - at * HOUR);
    full.files.set(name, `${line}\n${" ".repeat(CAP / 4)}`);
  }
  await open(full).journal.load();
  expect(full.size()).toBeLessThanOrEqual(CAP);
  expect(full.hours()).toEqual(["2026-11-29T07", "2026-11-29T08", "2026-11-29T09"]);
});

it("keeps only the hours endue.traffic.keep allows", async () => {
  expect([1, 24, 168].map(hoursOf)).toEqual([1, 24, 168]);
  for (const wrong of [undefined, null, 0, -1, 169, 1.5, "12", Number.NaN])
    expect(hoursOf(wrong), String(wrong)).toBe(24);

  for (const [keep, hours] of [
    [undefined, 24],
    [1, 1],
    [168, 168],
    [0, 24],
    [169, 24],
  ] as const) {
    const disk = createDisk();
    for (let at = 0; at < 200; at += 1) disk.files.set(...hour(START - at * HOUR));
    const window = await mount({ disk, settings: { keep } });
    // The hour that is under way, and each whose last minute is not yet so old.
    expect(disk.hours(), String(keep)).toHaveLength(hours + 1);
    expect(disk.hours()[0]).toBe(new Date(START - hours * HOUR).toISOString().slice(0, 13));
    expect(disk.trash.size).toBe(200 - hours - 1);
    window.close();
  }

  // A smaller number drops the hours with the next minute.
  const disk = createDisk();
  for (let at = 0; at < 30; at += 1) disk.files.set(...hour(START - at * HOUR));
  const window = await mount({ disk });
  window.set("keep", 2);
  await window.pass(61_000, 1_000);
  expect(disk.hours()).toEqual(["2026-11-29T07", "2026-11-29T08", "2026-11-29T09"]);
  window.close();
});

it("survives a restart", async () => {
  const disk = createDisk();
  const before = open(disk);
  before.look(0);
  before.look(2_000, row(1, "192.0.2.10", 100, 10));
  // The page goes in the middle of a minute, and is back within it.
  await before.journal.save();
  before.look(4_000, row(1, "192.0.2.10", 130, 20), row(2, "203.0.113.9", 7, 7, 50_002));
  await before.journal.save();
  before.look(MINUTE, row(1, "192.0.2.10", 140, 20));
  await before.journal.save();
  const kept = before.journal.destinations();
  expect(kept.map(({ bytesIn, bytesOut }) => [bytesIn, bytesOut])).toEqual([
    [140, 20],
    [7, 7],
  ]);
  expect(disk.lines().reduce((sum, line) => sum + (line.address ? line.connections : 0), 0)).toBe(
    3,
  );

  const after = open(disk);
  await after.journal.load();
  expect(after.journal.destinations()).toEqual(kept);

  // A line that was cut, or is another version's, is skipped; what is added later has its own line.
  const [name] = disk.files.keys();
  const other = `{"v":2,"minute":"2026-11-29T09:00Z"}\n{"v":1,"minute":"2026-11-29T09:0`;
  disk.files.set(name ?? "", `${disk.files.get(name ?? "")}\n${other}`);
  const cut = open(disk);
  await cut.journal.load();
  expect(cut.journal.destinations()).toEqual(kept);
  cut.look(2 * MINUTE);
  cut.look(2 * MINUTE + 2_000, row(1, "198.51.100.7", 3, 3));
  await cut.journal.save();
  const third = open(disk);
  await third.journal.load();
  expect(third.journal.destinations()).toHaveLength(3);

  // A folder that cannot be read is said, what this page saw is kept, and both are one when it can.
  disk.fails["fs.list"] = "permission_denied";
  const blind = open(disk);
  blind.look(0);
  blind.look(2_000, row(1, "198.51.100.99", 3, 3));
  await blind.journal.save();
  expect(blind.journal.trouble()).toBe("unreadable");
  expect(blind.journal.destinations()).toHaveLength(1);
  disk.fails["fs.list"] = "";
  await blind.journal.save();
  expect(blind.journal.trouble()).toBeNull();
  expect(blind.journal.destinations()).toHaveLength(4);

  // The window saves the minute that is under way when the desk unloads it.
  const folder = createDisk();
  const window = await mount({ disk: folder });
  await window.pass(5_000);
  expect(folder.lines()).toEqual([]);
  await window.unload();
  expect(folder.lines().length).toBeGreaterThan(4);
});

it("is empty after endue.traffic.clear", async () => {
  const disk = createDisk();
  disk.files.set(...hour(START - HOUR));
  const window = await mount({ disk });
  await window.pass(61_000, 1_000);
  expect(disk.hours()).toEqual(["2026-11-29T08", "2026-11-29T09"]);
  const found = async () => (await window.invoke("endue.traffic.destinations")).destinations;
  expect((await found()).length).toBeGreaterThan(3);

  await window.invoke("endue.traffic.clear");
  expect(disk.files.size).toBe(0);
  expect(disk.trash.size).toBe(2);
  expect(await found()).toEqual([]);
  expect(window.app.destinations()).toEqual([]);
  const since = { since: "2026-11-29T00:00:00Z" };
  expect(await window.invoke("endue.traffic.destinations", since)).toEqual({ destinations: [] });
  expect(window.shown()).toBe(1);

  // It goes on from there.
  await window.pass(61_000, 1_000);
  expect(disk.hours()).toEqual(["2026-11-29T09"]);
  const first = Date.parse((await found())[0].firstSeen);
  expect(first).toBeGreaterThanOrEqual(START + MINUTE);
  window.close();
});

it("only appends to a file that exists", async () => {
  const window = await mount();
  await window.pass(4 * MINUTE, 1_000);
  await window.unload();
  const written = window.disk.calls.filter(({ method }) => method === "fs.write");
  const over = written.filter(({ there }) => there);
  expect(over.length).toBeGreaterThanOrEqual(3);
  for (const { append } of over) expect(append).toBe(true);
  expect(written.filter(({ there, append }) => !there && !append)).toHaveLength(1);
});
