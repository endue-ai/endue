/**
 * desk.processes (ADR 0464): the desk's own processes with their memory and CPU, from the core's
 * app.processes, and with sampleSeconds how each one's memory changed over that time. "How much
 * does the desk use?" and "is it leaking?" are one call each, read-only, without the Terminal.
 */
import type { BridgeClient, DeskProcess, DeskProcessKind } from "@endue-ai/bridge";
import { PROCESS_TOOLS } from "../agent-specs";
import type { Clock } from "../clock";
import type { Commands } from "../commands";
import { policyWords } from "./words";

export const PROCESSES = "desk.processes";
/** The longest time between two samples, in seconds. */
export const MAX_SAMPLE_SECONDS = 60;
const MB = 1024 * 1024;

/** A process as the command answers it: with its change in memory when it was sampled twice. */
type Listed = DeskProcess & { rssChangeBytes?: number };

export function installProcessTools(
  commands: Commands,
  bridge: BridgeClient,
  clock: Clock,
  say = policyWords(),
): void {
  const read = async () =>
    (await bridge.call("app.processes", { scope: { permission: "perm:manage" } })).processes;
  commands.define(PROCESSES, {
    owner: "desk",
    title: () => say("processes"),
    agent: PROCESS_TOOLS.processes,
    run: async (args) => {
      const seconds = sampleSeconds(args);
      const first = await read();
      if (!seconds) return answer(first);
      await new Promise<void>((resolve) => clock.after(seconds * 1000, resolve));
      return answer(await read(), first, seconds);
    },
  });
}

/** The seconds between two samples the caller asked for: a whole number up to the most, or none. */
function sampleSeconds(args: unknown): number {
  const asked = (args as { sampleSeconds?: unknown } | undefined)?.sampleSeconds;
  if (typeof asked !== "number" || !Number.isFinite(asked)) return 0;
  return Math.min(MAX_SAMPLE_SECONDS, Math.max(0, Math.round(asked)));
}

/** The processes, their totals by kind and in all, and a line that says them. */
export function answer(now: DeskProcess[], before?: DeskProcess[], seconds?: number) {
  const was = new Map(before?.map((p) => [p.pid, p.rssBytes]));
  const processes: Listed[] = now.map((p) => {
    const earlier = was.get(p.pid);
    return earlier === undefined ? p : { ...p, rssChangeBytes: p.rssBytes - earlier };
  });
  const sum = (list: DeskProcess[]) => list.reduce((all, p) => all + p.rssBytes, 0);
  const byKind: Partial<Record<DeskProcessKind, number>> = {};
  for (const p of now) byKind[p.kind] = (byKind[p.kind] ?? 0) + p.rssBytes;
  const cpu = now.reduce((all, p) => all + p.cpuPercent, 0);
  const total = {
    processes: now.length,
    rssBytes: sum(now),
    cpuPercent: Math.round(cpu * 10) / 10,
    ...(before ? { rssChangeBytes: sum(now) - sum(before) } : {}),
  };
  return {
    processes,
    total,
    byKind,
    ...(seconds ? { sampledSeconds: seconds } : {}),
    said: said(now, total, seconds),
  };
}

function said(
  now: DeskProcess[],
  total: { rssBytes: number; cpuPercent: number; rssChangeBytes?: number },
  seconds?: number,
): string {
  if (now.length === 0) return "The desk's processes could not be found in the system's list.";
  const largest = now.reduce((a, b) => (b.rssBytes > a.rssBytes ? b : a));
  const lines = [
    `The desk runs ${now.length} processes using ${mb(total.rssBytes)} MB of memory and ${total.cpuPercent}% CPU in all; memory they share is counted once for each.`,
    `The largest is ${largest.name} (${largest.kind}) at ${mb(largest.rssBytes)} MB.`,
  ];
  if (seconds && total.rssChangeBytes !== undefined) {
    const change = total.rssChangeBytes;
    const sign = change > 0 ? "+" : change < 0 ? "-" : "";
    lines.push(`Over ${seconds} s its memory changed by ${sign}${mb(Math.abs(change))} MB.`);
  }
  return lines.join(" ");
}

const mb = (bytes: number) => Math.round(bytes / MB);
