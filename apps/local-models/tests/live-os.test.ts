// The OS programs' outputs, from the committed ones, and the proc.spawn each reader makes.
import "./english";
import { afterEach, describe, expect, it } from "vitest";
import { readMachine } from "../ui/live/machine.js";
import { READERS } from "../ui/live/os.js";
import { createPrograms } from "../ui/live/programs.js";
import { REASONS } from "../ui/live/reading.js";
import { createProcs } from "../ui/proc.js";
import { catalog, fakeClock, fixture } from "./live-harness.js";
import { type NodeBridge, nodeBridge } from "./node-bridge.js";

const AT = 1_000_000;
const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
const none = { code: 1, stdout: "", stderr: "" };
let bridge: NodeBridge | undefined;
afterEach(() => bridge?.close());

describe("the OS programs", () => {
  it("reads each OS program's output from its fixture", async () => {
    const bytes = { unit: "bytes", at: AT };
    expect(READERS.process.read(ok(fixture("ps.txt")), AT, 4242)).toEqual({
      ...bytes,
      value: 6291456 * 1024,
      source: "/bin/ps, pid 4242",
    });
    expect(READERS.holder.read(ok(fixture("lsof.txt")), "127.0.0.1", 8080)).toEqual({ pid: 4242 });
    // Several hold the port: the one on the server's own address.
    const both = `p7\nf3\nn*:8080\np8\nf4\nn[::1]:8080\n${fixture("lsof.txt")}`;
    expect(READERS.holder.read(ok(both), "127.0.0.1", 8080)).toEqual({ pid: 4242 });

    expect(READERS.memory.read(ok(fixture("sysctl.txt")), AT)).toEqual({
      pressure: {
        value: "warning",
        unit: "state",
        source: "/usr/sbin/sysctl kern.memorystatus_vm_pressure_level",
        at: AT,
      },
      free: {
        ...bytes,
        value: 100_000 * 16384,
        source:
          "/usr/sbin/sysctl vm.page_free_count + vm.page_purgeable_count + vm.page_pageable_external_count",
      },
      swap: { ...bytes, value: 1536.5 * 1024 ** 2, source: "/usr/sbin/sysctl vm.swapusage" },
    });
    const gpu = "/usr/sbin/ioreg IOAccelerator";
    expect(READERS.gpu.read(ok(fixture("ioreg.txt")), AT)).toEqual({
      gpu: { value: 42, unit: "%", source: `${gpu} Device Utilization %`, at: AT },
      gpuMemory: { ...bytes, value: 3221225472, source: `${gpu} In use system memory` },
    });
    expect(READERS.nvidia.read(ok(fixture("nvidia-smi.txt")), AT)).toEqual({
      gpu: { value: 91, unit: "%", source: "nvidia-smi utilization.gpu", at: AT },
      gpuMemory: { ...bytes, value: 10240 * 1024 ** 2, source: "nvidia-smi memory.used" },
    });
    const state = (value: string, source: string) => ({ value, unit: "state", source, at: AT });
    expect(READERS.power.read(ok(fixture("pmset-batt.txt")), AT)).toEqual({
      power: state("battery", "/usr/bin/pmset -g batt"),
    });
    expect(READERS.thermal.read(ok(fixture("pmset-therm.txt")), AT)).toEqual({
      thermal: state("none", "/usr/bin/pmset -g therm"),
    });
    expect(READERS.thermal.read(ok(fixture("pmset-therm-limited.txt")), AT)).toEqual({
      thermal: state("throttled", "/usr/bin/pmset -g therm"),
    });

    // Each reader names its program and arguments, and the spawn carries exactly those.
    const named = (name: keyof typeof READERS, subject?: number) => [
      READERS[name].program,
      READERS[name].args(subject),
    ];
    const expected = [
      ["/bin/ps", ["-o", "pid=,rss=", "-p", "4242"]],
      ["/usr/sbin/lsof", ["-nP", "-iTCP:8080", "-sTCP:LISTEN", "-Fpn"]],
      [
        "/usr/sbin/sysctl",
        [
          "kern.memorystatus_vm_pressure_level",
          "vm.swapusage",
          "vm.page_free_count",
          "vm.page_purgeable_count",
          "vm.page_pageable_external_count",
          "vm.pagesize",
        ],
      ],
      ["/usr/sbin/ioreg", ["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"]],
      ["/usr/bin/pmset", ["-g", "batt"]],
      ["/usr/bin/pmset", ["-g", "therm"]],
      ["nvidia-smi", ["--query-gpu=utilization.gpu,memory.used", "--format=csv,noheader,nounits"]],
    ];
    expect([
      named("process", 4242),
      named("holder", 8080),
      named("memory"),
      named("gpu"),
      named("power"),
      named("thermal"),
      named("nvidia"),
    ]).toEqual(expected);

    bridge = nodeBridge({
      machine: {
        processes: [{ pid: 4242, uid: 501, rss: 1, listens: "127.0.0.1:8080" }],
        outputs: { "nvidia-smi": fixture("nvidia-smi.txt") },
      },
    });
    const { run } = createPrograms({ bridge, procs: createProcs(bridge) });
    const { signal } = new AbortController();
    await run(READERS.process, signal, 4242);
    await run(READERS.holder, signal, 8080);
    for (const name of ["memory", "gpu", "power", "thermal", "nvidia"] as const)
      await run(READERS[name], signal);
    const spawns = bridge.calls.filter((c) => c.method === "proc.spawn");
    expect(spawns.map(({ params }) => [params.command, params.args])).toEqual(expected);
    for (const { params } of spawns) expect(params.scope.commands).toContain(params.command);
    for (const { params } of spawns.slice(0, 6))
      expect(params.scope).toEqual({ permission: "proc:spawn", commands: [params.command] });
  });

  it("output that is absent or unreadable is missing, in the platform's sentence", async () => {
    const say = catalog("en");
    expect(say[REASONS.gpu]).toBe("This computer does not report GPU use to apps");
    const unreadable = [undefined, ok(""), ok("Something else entirely\n"), ok("\0\n= = =\n")];
    for (const out of unreadable) {
      expect(READERS.process.read(out, AT, 4242)).toEqual({ missing: REASONS.memory });
      expect(READERS.holder.read(out, "127.0.0.1", 8080)).toEqual({ missing: REASONS.memory });
      expect(READERS.memory.read(out, AT)).toEqual({
        pressure: { missing: REASONS.pressure },
        free: { missing: REASONS.free },
        swap: { missing: REASONS.swap },
      });
      for (const reader of [READERS.gpu, READERS.nvidia])
        expect(reader.read(out, AT)).toEqual({
          gpu: { missing: REASONS.gpu },
          gpuMemory: { missing: REASONS.gpu },
        });
      expect(READERS.power.read(out, AT)).toEqual({});
      expect(READERS.thermal.read(out, AT)).toEqual({});
    }
    for (const reason of [REASONS.memory, REASONS.pressure, REASONS.free, REASONS.swap])
      expect(say[reason]).toMatch(/^This computer does not report .+ to apps$/);

    // A counter that is gone takes only its own reading with it; a value the GPU will not give is none.
    const part = fixture("sysctl.txt").replace(/^vm\.page_purgeable_count.*\n/m, "");
    expect(READERS.memory.read(ok(part), AT)).toMatchObject({
      pressure: { value: "warning" },
      free: { missing: REASONS.free },
      swap: { value: 1536.5 * 1024 ** 2 },
    });
    const level = fixture("sysctl.txt").replace("level: 2", "level: 3");
    expect(READERS.memory.read(ok(level), AT).pressure).toEqual({ missing: REASONS.pressure });
    expect(READERS.nvidia.read(ok("[N/A], 512\n"), AT)).toMatchObject({
      gpu: { missing: REASONS.gpu },
      gpuMemory: { value: 512 * 1024 ** 2 },
    });
    expect(READERS.thermal.read(ok("Thermal Warning Level = 255\n"), AT)).toEqual({});
    // No such process, and nothing of the person's on the port, are answers.
    expect(READERS.process.read(none, AT, 4242)).toEqual({ missing: REASONS.ended });
    expect(READERS.holder.read(none, "127.0.0.1", 8080)).toEqual({ missing: REASONS.process });

    // Programs that are not installed, and a platform with no readers of its own.
    const gone = { "/usr/sbin/sysctl": null, "/usr/sbin/ioreg": null, "/usr/bin/pmset": null };
    bridge = nodeBridge({
      machine: {
        outputs: { ...gone, "/usr/bin/pmset -g batt": null, "/usr/bin/pmset -g therm": null },
      },
    });
    const { run } = createPrograms({ bridge, procs: createProcs(bridge) });
    const { signal } = new AbortController();
    const nothing = {
      pressure: { missing: REASONS.pressure },
      free: { missing: REASONS.free },
      swap: { missing: REASONS.swap },
      gpu: { missing: REASONS.gpu },
      gpuMemory: { missing: REASONS.gpu },
    };
    const clock = fakeClock(AT);
    expect(await readMachine({ run, clock, platform: "mac", signal })).toEqual(nothing);
    const before = bridge.calls.length;
    expect(await readMachine({ run, clock, platform: "other", signal })).toEqual(nothing);
    // Elsewhere only nvidia-smi is tried, and one that is not installed only once.
    const tried = bridge.calls.slice(before).map(({ params }) => params.command);
    expect(new Set(tried)).toEqual(new Set(["nvidia-smi"]));
    const after = bridge.calls.length;
    await readMachine({ run, clock, platform: "other", signal });
    expect(bridge.calls.length).toBe(after);
  });
});
