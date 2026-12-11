// @vitest-environment jsdom
import { expect, it } from "vitest";
import { end, listening, mount, take, withMore } from "./harness";

const SERVER = {
  command: "node e2e.js --auth-token s3cr3t-value",
  started: "Sun Nov 29 08:41:00 2026",
};

it("endue.ports.left lists what is left behind with its reason", async () => {
  // An end-to-end server that run-7's checks started.
  const window = await mount({
    computer: withMore(listening(960, [4500], { ...SERVER, ppid: 604 })),
  });
  // The run ends, and its server stays.
  for (const pid of [601, 602, 603, 604, 960]) end(window.computer, pid);
  take(window.computer, listening(960, [4500], { ...SERVER, ppid: 1 }));
  await window.pass(2_000);

  const ask = (args = {}) => window.invoke("endue.ports.left", args, { caller: "agent:claude" });
  const { at, left } = await ask();
  expect(typeof at).toBe("string");
  expect(left).toEqual([
    expect.objectContaining({
      ...{
        pid: 810,
        process: "node",
        ports: [3000],
        rule: "project-listener",
        memory: 60 * 2 ** 20,
      },
      since: expect.any(String),
      reason: "What started it is gone, but it still listens from the app folder.",
      project: expect.objectContaining({ name: "app" }),
    }),
    expect.objectContaining({
      ...{ pid: 960, process: "node", ports: [4500], rule: "owner-ended" },
      was: expect.objectContaining({ kind: "run", runId: "run-7" }),
      reason: "Agent run: claude started it and has ended, but it still listens.",
    }),
  ]);
  // Command lines only as they are masked.
  expect(left[1].command).toContain("•••");
  expect(JSON.stringify(left)).not.toContain("s3cr3t");

  const pids = async (args: object) =>
    (await ask(args)).left.map(({ pid }: { pid: number }) => pid);
  expect(await pids({ run: "run-7" })).toEqual([960]);
  expect(await pids({ owner: "run" })).toEqual([960]);
  expect(await pids({ project: "app" })).toEqual([810, 960]);
  expect(await pids({ project: "shop" })).toEqual([]);
  await expect(ask({ owner: "boss" })).rejects.toThrow(/owners/);
  window.close();
});
