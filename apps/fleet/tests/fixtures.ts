// The runs the tests share, in every state, on one clock; and the app's own files as JSON.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type {
  AppManifest,
  Item,
  Language,
  MessageCatalog,
  UniversalView,
} from "../../../packages/bridge/src/index";

export const app = join(import.meta.dirname, "..");
// biome-ignore lint/suspicious/noExplicitAny: a JSON file of the app's.
export const json = (path: string): any => JSON.parse(readFileSync(join(app, path), "utf8"));
export const manifest = (): AppManifest => json("app.json");
export const view = (): UniversalView => json("view.json");
const LANGUAGES = ["en", "ko", "ja", "zh", "fr", "de"] as const;
export const catalogs = Object.fromEntries(
  LANGUAGES.map((language) => [language, json(`messages/${language}.json`)]),
) as Record<Language, MessageCatalog>;

/** The clock of every test, and the time Fleet first ran: runs that ended before it count as seen. */
export const NOW = Date.parse("2026-11-05T10:00:00Z");
export const SINCE = "2026-11-05T00:00:00Z";
export const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
export const LOCAL = { connector: "desk.agents.local", instance: "default" };
export const OBSERVED = { connector: "desk.agents.observed", instance: "default" };

/** A run as the core indexes it. */
export const run = (id: string, state: string, extra: Record<string, unknown> = {}): Item =>
  ({
    kind: "run",
    id,
    source: LOCAL,
    title: `Run ${id}`,
    updatedAt: ago(30),
    agent: "claude",
    state,
    startedAt: ago(30),
    ...extra,
  }) as Item;

/** Runs in every state: what each one needs, if anything, is in its id. */
export const RUNS: Item[] = [
  run("w-new", "waiting", {
    title: "Clean the build",
    agent: "eris",
    waitingFor: "approval",
    approval: "ap-2",
    command: "rm -rf build",
    updatedAt: ago(2),
    activeAt: ago(2),
  }),
  run("w-old", "waiting", {
    title: "Deploy the site",
    waitingFor: "approval",
    approval: "ap-1",
    command: "git push",
    updatedAt: ago(12),
    activeAt: ago(12),
    cwd: "/work/site",
    project: "site",
    branch: "main",
    access: "agent",
    shares: ["r-busy"],
  }),
  run("w-ask", "waiting", {
    title: "Pick a database",
    source: OBSERVED,
    agent: "codex",
    waitingFor: "answer",
    question: "Postgres or SQLite?",
    updatedAt: ago(6),
    startedAt: ago(20),
    cwd: "/work/db",
    open: { app: "endue.terminal", process: "p-7" },
  }),
  run("f-tests", "failed", {
    title: "Fix the login",
    source: { connector: "desk.agents", instance: "default" },
    result: "3 tests failed",
    endedAt: ago(5),
    updatedAt: ago(5),
  }),
  run("f-limit", "failed", {
    title: "Translate the docs",
    waitingFor: "limit",
    resumesAt: new Date(NOW + 90 * 60_000).toISOString(),
    endedAt: ago(20),
    updatedAt: ago(20),
  }),
  run("f-yesterday", "failed", { endedAt: "2026-11-04T20:00:00Z", updatedAt: ago(600) }),
  run("q-quiet", "running", { title: "Refactor the parser", agent: "codex", activeAt: ago(15) }),
  run("q-observed", "running", {
    title: "Long build",
    source: OBSERVED,
    agent: "codex",
    activeAt: ago(11),
    cwd: "/work/build",
  }),
  run("r-busy", "running", {
    title: "Write the tests",
    agent: "codex",
    activeAt: ago(1),
    cwd: "/work/site",
    project: "site",
    branch: "main",
    access: "agent",
    shares: ["w-old"],
  }),
  run("d-pr", "done", { title: "Open the PR", result: "Opened PR 12", endedAt: ago(30) }),
  run("d-bare", "done", { title: "Tidy the notes", endedAt: ago(8), updatedAt: ago(8) }),
  run("c-gone", "cancelled", { endedAt: ago(3), updatedAt: ago(3) }),
];
