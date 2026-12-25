import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { allowed, collect, openFiles, readReport, reports } from "../ui/collect.js";
import { notebook } from "./reports.js";

afterEach(() => {
  vi.useRealTimers();
});

it("requests only declared commands and never spawns after denial", async () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, "../app.json"), "utf8"));
  const request = vi.fn(async () => ({ granted: false }));
  const call = vi.fn();
  await expect(
    collect(
      { perm: { request }, messages: { t: () => "Read local reports" }, bridge: { call } },
      new AbortController().signal,
    ),
  ).rejects.toThrow("denied");
  expect(call).not.toHaveBeenCalled();
  expect(new Set(manifest.permissions[0].commands)).toEqual(
    new Set(Object.values(reports).map(([cmd]) => cmd)),
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it("reads early output in order and releases its event subscription", async () => {
  type Event = { event: string; data: Record<string, unknown> };
  let emit = (_event: Event) => {};
  const off = vi.fn();
  const bridge = {
    onEvent(listener: typeof emit) {
      emit = listener;
      return off;
    },
    async call() {
      emit({ event: "proc.output", data: { procId: "other", data: "unrelated" } });
      for (const bytes of [[0xec], [0x84, 0xbc]])
        emit({
          event: "proc.output",
          data: {
            procId: "job",
            data: Buffer.from(bytes).toString("base64"),
            encoding: "base64",
            stream: "stdout",
          },
        });
      emit({ event: "proc.exit", data: { procId: "job", code: 0 } });
      return { procId: "job" };
    },
  };
  expect(await readReport(bridge, reports.hardware, new AbortController().signal)).toBe("센");
  expect(off).toHaveBeenCalledOnce();
});

it("finds out whether it may read without asking, and a grant for one time is not enough", async () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, "../app.json"), "utf8"));
  const call = vi.fn();
  for (const [grants, may] of [
    [[], false],
    [[{ duration: "once" }], false],
    [[{ duration: "always" }], true],
  ]) {
    call.mockResolvedValueOnce({ grants });
    expect(await allowed({ bridge: { call } })).toBe(may);
  }
  for (const [method, { permission }] of call.mock.calls) {
    expect(method).toBe("perm.query");
    expect(new Set(permission.commands)).toEqual(new Set(manifest.permissions[0].commands));
  }
});

/** A bridge whose processes print a reading, each when its turn comes. */
function host(values: Record<string, unknown>, wait: (argv: string[]) => Promise<void>, code = 0) {
  type Event = { event: string; data: Record<string, unknown> };
  const listeners = new Set<(event: Event) => void>();
  const spawned: string[][] = [];
  const killed: string[][] = [];
  let running = 0;
  let most = 0;
  const bridge = {
    onEvent(listener: (event: Event) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async call(method: string, params: { command: string; args: string[]; procId?: string }) {
      if (method === "proc.kill") return killed.push(spawned[Number(params.procId) - 1] ?? []);
      const argv = [params.command, ...params.args];
      const procId = String(spawned.push(argv));
      most = Math.max(most, ++running);
      const key = Object.entries(reports).find(([, it]) => it.join() === argv.join())?.[0];
      const data = key ? values[key] : Object.values(values.files ?? {})[0];
      void wait(argv).then(() => {
        running--;
        const tell = (event: string, more: object) => {
          for (const listener of listeners) listener({ event, data: { procId, ...more } });
        };
        tell("proc.output", { stream: "stdout", encoding: "utf8", data });
        tell("proc.exit", { code });
      });
      return { procId };
    },
  };
  return { bridge, spawned, killed, most: () => most };
}

const granted = {
  perm: { request: async () => ({ granted: true }) },
  messages: { t: (key: string) => key },
};

it("gives the map before the Wi-Fi scan is done, with three processes at once at most", async () => {
  let finish = () => {};
  const scan = new Promise<void>((done) => {
    finish = done;
  });
  const isScan = (argv: string[]) => argv.includes("SPAirPortDataType");
  const { bridge, most } = host(notebook, (argv) => (isScan(argv) ? scan : Promise.resolve()));
  const early = vi.fn();
  const done = vi.fn();
  const signal = new AbortController().signal;
  const reading = collect({ ...granted, bridge }, signal, false, early).then(done);
  await vi.waitFor(() => expect(early).toHaveBeenCalledOnce());
  expect(done).not.toHaveBeenCalled();
  const ids = (root: { map: { paths: { id: string }[] } }) => root.map.paths.map((p) => p.id);
  expect(ids(early.mock.calls[0]?.[0])).toEqual(["internet", "files", "audio", "measure"]);
  expect(JSON.stringify(early.mock.calls[0]?.[0])).toContain("status.reading");
  finish();
  await reading;
  expect(JSON.stringify(done.mock.calls[0]?.[0])).toContain("Studio");
  expect(JSON.stringify(done.mock.calls[0]?.[0])).not.toContain("status.reading");
  expect(most()).toBeLessThanOrEqual(3);
});

it("tells why no report came, and that none did when every program ran", async () => {
  const signal = new AbortController().signal;
  const refused = Object.assign(new Error("proc.spawn: io_error"), { code: "io_error" });
  const none = { call: async () => Promise.reject(refused), onEvent: () => () => {} };
  await expect(collect({ ...granted, bridge: none }, signal)).rejects.toMatchObject({
    message: "failed",
    cause: refused,
  });
  const { bridge } = host({}, async () => {}, 2);
  await expect(collect({ ...granted, bridge }, signal)).rejects.toMatchObject({
    message: "failed",
    cause: undefined,
  });
});

it("asks for open files on USB drives only, and never for their names", async () => {
  const { bridge, spawned } = host(notebook, async () => {});
  await collect({ ...granted, bridge }, new AbortController().signal);
  const known = new Set(Object.values(reports).map((argv) => argv.join()));
  const others = spawned.filter((argv) => !known.has(argv.join()));
  expect(others).toEqual([openFiles("/Volumes/Field notes")]);
  const options = others[0]?.slice(0, -2) ?? [];
  expect(others[0]?.slice(-2)).toEqual(["--", "/Volumes/Field notes"]);
  expect(options.find((option) => option.startsWith("-F"))).not.toContain("n");
});

it("gives the Wi-Fi scan more time than a report that hangs", async () => {
  vi.useFakeTimers();
  const hang = ["SPAirPortDataType", "SPHardwareDataType"];
  const { bridge, killed } = host(notebook, (argv) =>
    hang.includes(argv.at(-1) ?? "") ? new Promise(() => {}) : Promise.resolve(),
  );
  const done = collect({ ...granted, bridge }, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(killed).toEqual([reports.hardware]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(killed).toEqual([reports.hardware, reports.wifi]);
  // The rest of the map does not depend on either.
  expect((await done).map.paths.map((path) => path.id)).toContain("internet");
});
