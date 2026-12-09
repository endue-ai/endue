// @vitest-environment jsdom
import type { DeskProcess } from "@endue-ai/bridge";
import { expect, it } from "vitest";
import { browserCore } from "../bridge/core";
import { ManualClock } from "../clock";
import { createRuntime } from "../runtime";
import { invokeAsEris } from "./agent-tool-test";
import { PROCESSES } from "./process-tools";

const MB = 1024 * 1024;

const at = (voice: number): DeskProcess[] => [
  { pid: 501, parentPid: 1, kind: "desk", name: "endue", rssBytes: 300 * MB, cpuPercent: 4.2 },
  {
    pid: 502,
    parentPid: 501,
    kind: "gpu",
    name: "endue Helper (GPU)",
    rssBytes: 180 * MB,
    cpuPercent: 6.1,
  },
  {
    pid: 503,
    parentPid: 501,
    kind: "page",
    name: "endue Helper (Renderer)",
    rssBytes: 240 * MB,
    cpuPercent: 2.5,
  },
  {
    pid: 505,
    parentPid: 501,
    kind: "helper",
    name: "eris-voice",
    rssBytes: voice * MB,
    cpuPercent: 0,
  },
  {
    pid: 506,
    parentPid: 501,
    kind: "program",
    name: "zsh",
    startedBy: "endue.terminal",
    rssBytes: 6 * MB,
    cpuPercent: 0,
  },
];

async function desk(samples: DeskProcess[][]) {
  const scopes: unknown[] = [];
  const core = browserCore({
    manifests: [],
    handlers: {
      "app.processes": (params) => {
        scopes.push(params.scope);
        return { processes: samples[Math.min(scopes.length, samples.length) - 1] ?? [] };
      },
    },
  });
  const clock = new ManualClock();
  const runtime = createRuntime({
    root: document.createElement("div"),
    bridge: core.client,
    clock,
  });
  await runtime.ready;
  await runtime.commands.settled();
  return { core, clock, runtime, scopes };
}

it("names every process of the desk with totals by kind, the largest first in its line, read-only for Eris", async () => {
  const { core, runtime, scopes } = await desk([at(1300)]);
  try {
    expect(runtime.commands.readOnly(PROCESSES)).toBe(true);
    const answer = (await invokeAsEris(core.client, PROCESSES)) as Record<string, unknown>;
    expect(scopes).toEqual([{ permission: "perm:manage" }]);
    expect(answer.processes).toEqual(at(1300));
    expect(answer.total).toEqual({ processes: 5, rssBytes: 2026 * MB, cpuPercent: 12.8 });
    expect(answer.byKind).toEqual({
      desk: 300 * MB,
      gpu: 180 * MB,
      page: 240 * MB,
      helper: 1300 * MB,
      program: 6 * MB,
    });
    expect(answer.said).toBe(
      "The desk runs 5 processes using 2026 MB of memory and 12.8% CPU in all; memory they share is counted once for each. The largest is eris-voice (helper) at 1300 MB.",
    );
  } finally {
    runtime.dispose();
  }
});

it("samples twice sampleSeconds apart and gives each process's change in memory", async () => {
  const { core, clock, runtime, scopes } = await desk([at(1300), at(1364)]);
  try {
    const answering = invokeAsEris(core.client, PROCESSES, { sampleSeconds: 5 });
    await expect.poll(() => scopes.length).toBe(1);
    await expect
      .poll(() => {
        clock.advance(5000);
        return scopes.length;
      })
      .toBe(2);
    const answer = (await answering) as {
      processes: Array<{ pid: number; rssChangeBytes?: number }>;
      total: { rssChangeBytes?: number };
      sampledSeconds?: number;
      said: string;
    };
    expect(answer.sampledSeconds).toBe(5);
    expect(answer.processes.find((p) => p.pid === 505)?.rssChangeBytes).toBe(64 * MB);
    expect(answer.processes.find((p) => p.pid === 501)?.rssChangeBytes).toBe(0);
    expect(answer.total.rssChangeBytes).toBe(64 * MB);
    expect(answer.said).toContain("Over 5 s its memory changed by +64 MB.");
  } finally {
    runtime.dispose();
  }
});
