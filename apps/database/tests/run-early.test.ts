// What a client writes before its spawn answers (ui/run.js) is kept for its job; nothing is kept of
// a process this frame did not start.
import { afterEach, expect, it, vi } from "vitest";
import { createRunner, OUTPUT_LIMIT } from "../ui/run.js";

afterEach(() => vi.restoreAllMocks());

const ASK = { command: "psql", args: [], env: {} } as never;

function runner() {
  let hear = (_: unknown) => {};
  const spawns: Array<{ answer(procId: string): void; fail(): void }> = [];
  const call = vi.fn((method: string) =>
    method === "proc.spawn"
      ? new Promise((resolve, reject) =>
          spawns.push({
            answer: (procId) => resolve({ procId }),
            fail: () => reject(Object.assign(new Error("no"), { code: "unsupported" })),
          }),
        )
      : Promise.resolve({}),
  );
  const bridge = {
    call,
    onEvent: (fn: typeof hear) => {
      hear = fn;
    },
  };
  return {
    ...createRunner(bridge as never),
    spawns,
    write: (procId: string, data: string) =>
      hear({
        event: "proc.output",
        data: { procId, stream: "stdout", data, encoding: "utf8" },
      }),
    exit: (procId: string) => hear({ event: "proc.exit", data: { procId, code: 0 } }),
  };
}

it("keeps what a client writes and how it ends while its spawn has not answered", async () => {
  const r = runner();
  const run = r.run(ASK);
  r.write("other", "not ours");
  r.write("p1", "one ");
  r.write("p1", "two");
  r.exit("p1");
  r.spawns[0]?.answer("p1");
  await expect(run).resolves.toMatchObject({ code: 0, stdout: "one two" });
});

it("keeps nothing while no spawn is out, nor once the last one answered", async () => {
  const r = runner();
  r.write("p1", "before ");
  const failed = r.run(ASK);
  r.write("p1", "while another failed ");
  r.spawns[0]?.fail();
  await expect(failed).rejects.toThrow();
  const first = r.run(ASK);
  r.write("p1", "while another ran ");
  r.spawns[1]?.answer("p0");
  await vi.waitFor(() => expect(r.running()).toBe(1));
  r.write("p1", "after ");
  const second = r.run(ASK);
  r.write("p1", "mine");
  r.exit("p1");
  r.spawns[2]?.answer("p1");
  await expect(second).resolves.toMatchObject({ stdout: "mine" });
  r.exit("p0");
  await first;
});

it("keeps of one process no more than its job would take", async () => {
  const r = runner();
  const run = r.run(ASK);
  const chunk = "x".repeat(16 * 1024 * 1024);
  for (let i = 0; i < 1000; i++) r.write("p1", chunk);
  r.exit("p1");
  const taken = vi.spyOn(TextEncoder.prototype, "encode").mockReturnValue(new Uint8Array(1));
  r.spawns[0]?.answer("p1");
  await expect(run).resolves.toMatchObject({ code: 0 });
  expect(taken.mock.calls.length).toBeLessThan(10);
  // What is kept is more than a job takes, so a job whose output was cut here says it overflowed.
  expect(taken.mock.calls.length * chunk.length).toBeGreaterThan(OUTPUT_LIMIT);
});
