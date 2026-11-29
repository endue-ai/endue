// Each platform's programs' answers, what the feeding commands answered beside them, and the owner
// each process is expected to have. PT-02 to PT-04 and Traffic import them from here.
import { readFileSync } from "node:fs";
import { join as path } from "node:path";
import { type join as joined, readersFor } from "../lib/index.js";

const read = (platform: string, name: string) =>
  readFileSync(path(import.meta.dirname, "fixtures", platform, name), "utf8");
const json = (platform: string, name: string) => JSON.parse(read(platform, name));

type Feeds = "user" | "at" | "runs" | "terminals" | "containers" | "sessions";

export interface Expected {
  pid: number;
  owner: Record<string, unknown> & { kind: string };
  left?: { rule: string; since: string };
}

/** One platform's fixture: the programs' text, git's text by folder, the feeds, the expected table. */
function fixture(platform: "macos" | "linux") {
  return {
    platform,
    processes: read(platform, "ps.txt"),
    folders: read(platform, "cwd.txt"),
    listeners: read(platform, "listen.txt"),
    git: json(platform, "git.json") as Record<string, string>,
    feeds: json(platform, "feeds.json") as Pick<Parameters<typeof joined>[0], Feeds>,
    expected: json(platform, "expected.json") as Expected[],
  };
}

export const macos = { ...fixture("macos"), tools: read("macos", "tools.txt") };
export const linux = fixture("linux");
export type Fixture = ReturnType<typeof fixture>;

/** What an importing plugin hands to `join` for a fixture, as its readers read it. */
export function input(from: Fixture) {
  const readers = readersFor(from.platform);
  if (readers === "unsupported") throw new Error(`no readers for ${from.platform}`);
  const projects = Object.entries(from.git).map(([folder, text]) => [
    folder,
    readers.project.parse(text),
  ]);
  return {
    platform: from.platform,
    ...from.feeds,
    processes: readers.processes.parse(from.processes),
    folders: readers.folders.parse(from.folders),
    listeners: readers.listeners.parse(from.listeners),
    projects: Object.fromEntries(projects),
  };
}

/** One process as a reader answers it, for the tests that make their own. */
export function proc(pid: number, ppid: number, more: Record<string, unknown> = {}) {
  return {
    ...{ pid, ppid, pgid: pid, session: 0, tty: null, user: "person" },
    ...{ started: "2026-11-29T08:00:00", cpu: 0, rss: 1024, command: "worker", masked: 0 },
    ...more,
  };
}
