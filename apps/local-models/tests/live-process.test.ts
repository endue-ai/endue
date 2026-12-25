// The memory a server holds: the process the app started, else the one on the server's port; and
// the OS programs, which run only once the person allowed them.
import "./english";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { OPENAI_MODEL } from "../dev/fake-llm.mjs";
import { modelMeta, writeGguf } from "../dev/gguf-write.mjs";
import { PROGRAMS } from "../ui/live/os.js";
import { REASONS } from "../ui/live/reading.js";
import { catalog, type Mounted, mountLive } from "./live-harness.js";

let mounted: Mounted | undefined;
afterEach(() => mounted?.close());
const KIB = 1024;

it("the built-in engine's memory follows the pid the app started", async () => {
  // Something else of the person's answers on the port too: it is not the one that is read.
  mounted = await mountLive({
    servers: [],
    machine: { processes: [{ pid: 77, uid: 501, rss: 5, listens: "*:39281" }] },
  });
  const { app, begin, bridge, pass, readings, settle, spawns } = mounted;
  const pids: number[] = [];
  const call = bridge.call;
  bridge.call = async (method, params) => {
    const answer = await call(method, params);
    if (method === "proc.spawn" && params.command === "llama-server") pids.push(answer.pid);
    return answer;
  };
  const meta = { arch: "qwen3", name: "Sample", sizeLabel: "4B", fileType: 15, ctx: 4096 };
  writeGguf(
    join(bridge.root, ".endue/local-models/models/sample/Sample-GGUF/Sample-Q4_K_M.gguf"),
    modelMeta({ ...meta, layers: 4, embd: 64, heads: 4, kvHeads: 4, vocab: 100 }),
    1_000_000,
  );
  await app.local.scan();
  await begin();
  expect(spawns("/bin/ps")).toEqual([]);
  expect(await app.local.load(app.S.get().local[0] as never)).toBeTruthy();
  await pass(1000);

  expect(pids).toHaveLength(1);
  expect(readings("|Sample-Q4_K_M").memory).toMatchObject({
    value: 3_145_728 * KIB,
    unit: "bytes",
    source: `/bin/ps, pid ${pids[0]}`,
  });
  for (const { params } of spawns("/bin/ps")) expect(params.args.at(-1)).toBe(String(pids[0]));
  expect(spawns("/usr/sbin/lsof")).toEqual([]);

  // Ejected, it is not read any more.
  await app.local.eject(app.S.get().engines[0]?.id ?? "");
  await settle();
  const read = spawns().length;
  await pass(3000);
  expect(spawns().length).toBe(read);
});

it("a server the app did not start is followed by the process holding its port, and another person's process is missing", async () => {
  const holder = (pid: number, rss: number, listens: string, uid = 501) => ({
    pid,
    uid,
    rss,
    listens,
  });
  mounted = await mountLive({
    machine: {
      processes: [
        holder(5150, 2_097_152, "127.0.0.1:8080"),
        holder(5151, 4096, "127.0.0.1:11434"),
        holder(5152, 1, "127.0.0.1:8081"),
      ],
    },
  });
  const { begin, bridge, pass, readings, spawns } = mounted;
  await begin();
  expect(readings(OPENAI_MODEL.id).memory).toMatchObject({
    value: 2_097_152 * KIB,
    source: "/bin/ps, pid 5150",
  });
  expect(readings(OPENAI_MODEL.id)).not.toHaveProperty("process");
  // Ollama's model is in another process: its size is the server's word, the listener's its own.
  expect(readings("|qwen3:8b")).toMatchObject({
    memory: { source: "Ollama /api/ps size" },
    process: { value: 4096 * KIB, source: "/bin/ps, pid 5151" },
  });

  // The server was started again: its new process is the one that is read.
  bridge.machine.processes = [holder(6160, 1_048_576, "*:8080")];
  await pass(1000);
  expect(readings(OPENAI_MODEL.id).memory).toMatchObject({
    value: 1_048_576 * KIB,
    source: "/bin/ps, pid 6160",
  });

  // And again, by another person: no number, and their process is not read.
  bridge.machine.processes = [holder(7171, 999, "127.0.0.1:8080", 502)];
  await pass(1000);
  expect(readings(OPENAI_MODEL.id).memory).toEqual({ missing: REASONS.process });
  expect(catalog("en")[REASONS.process]).toBe("Not this person's process");
  expect(spawns("/bin/ps").map(({ params }) => params.args.at(-1))).not.toContain("7171");
});

it("the OS programs are asked for only when the person allows them, all at once", async () => {
  mounted = await mountLive({ servers: ["llama"], asks: true });
  const { begin, bridge, live, pass, readings, spawns } = mounted;
  const asked = () => bridge.calls.filter((c) => c.method === "perm.request");
  await begin();
  const refused = { missing: REASONS.permission };
  expect(readings(OPENAI_MODEL.id)).toMatchObject({
    contextSize: { value: 16384 },
    memory: refused,
    pressure: refused,
    free: refused,
    swap: refused,
    gpu: refused,
    gpuMemory: refused,
  });
  expect(readings(OPENAI_MODEL.id)).not.toHaveProperty("power");
  expect(readings(OPENAI_MODEL.id)).not.toHaveProperty("thermal");

  // Nothing is asked for, and a program that was refused is not tried again.
  const tried = spawns().length;
  await pass(5000);
  expect(asked()).toEqual([]);
  expect(spawns().length).toBe(tried);

  expect(await live.allow()).toBe(true);
  expect(asked()).toMatchObject([
    {
      params: {
        permission: { permission: "proc:spawn", commands: [...PROGRAMS] },
        duration: "always",
        again: true,
      },
    },
  ]);
  await pass(1000);
  expect(readings(OPENAI_MODEL.id)).toMatchObject({
    pressure: { value: "warning" },
    gpu: { value: 42 },
    power: { value: "battery" },
  });
});
