// The fake core of the build tests (ADR 0952, ADR 0958): app.build, app.build.read, app.build.drop
// and app.trial as the core answers them, and what the tests ask for. Never shipped.
import type { desk, File } from "./fixtures";

export const READY = [
  { id: "codex", name: "Codex", program: "/bin/codex", home: "/home/a/.codex" },
  { id: "claude", name: "Claude Code", program: "/bin/claude", home: "/home/a/.claude" },
];
export const PAGE: File[] = [
  { path: "make.json", text: JSON.stringify({ description: "Today's weather in Seoul." }) },
  { path: "index.html", text: "<main id=today></main>" },
  { path: "script.js", text: "document.getElementById('today').textContent = 'Sunny';" },
];

export type Read = {
  state: string;
  files: File[];
  skipped?: Array<{ path: string; why: string }>;
  error?: string;
};

/** A trial that passes: a page that drew, threw nothing and names no commands (ADR 0958). */
export const PASSED = (app: string) => ({
  app,
  report: { problems: [], blank: false, answers: null },
  image: "iVBORw0KGgo=",
  width: 480,
  height: 560,
  picture: `/data/builds/.pictures/${app}.png`,
});

/**
 * A core that builds as app.build does: one folder per app, run ids counted, states as set; it
 * answers app.trial with `trial`, a passing one unless a test sets another, and keeps what it asked.
 */
export function builder(agents: unknown[] = READY) {
  const builds = new Map<string, Read & { runId: string; agent: string }>();
  const started: Array<Record<string, unknown>> = [];
  const trials: Array<Record<string, unknown>> = [];
  const trial: { answer: (app: string) => Promise<unknown> } = {
    answer: (app) => Promise.resolve(PASSED(app)),
  };
  let runs = 0;
  const answer = (method: string, params: Record<string, unknown>) => {
    const app = String(params.app);
    if (method === "agents.list") return Promise.resolve({ agents });
    if (method === "app.trial") {
      trials.push(params);
      return trial.answer(app);
    }
    if (method === "app.build") {
      started.push(params);
      runs += 1;
      const runId = `run-${runs}`;
      const kept = builds.get(app);
      builds.set(app, {
        state: "running",
        files: params.again ? (kept?.files ?? []) : [],
        runId,
        agent: String(params.agent),
      });
      return Promise.resolve({
        run: { runId, agent: params.agent, state: "running" },
        folder: `/data/builds/${app}`,
      });
    }
    if (method === "app.build.read") {
      const held = builds.get(app);
      if (!held)
        return Promise.reject(
          Object.assign(new Error(`no build of ${app}`), { code: "not_found" }),
        );
      return Promise.resolve({
        app,
        folder: `/data/builds/${app}`,
        startedAt: "2026-12-24T00:00:00Z",
        skipped: [],
        ...held,
      });
    }
    if (method === "app.build.drop") return Promise.resolve({ dropped: builds.delete(app) });
    return undefined;
  };
  /** The build of `app` ends `read`; the run's end is heard. */
  const end = (d: ReturnType<typeof desk>, app: string, read: Read) => {
    const held = builds.get(app);
    if (!held) throw new Error(`no build of ${app}`);
    builds.set(app, { ...held, ...read });
    const kind = read.state === "timed-out" ? "stopped" : read.state;
    d.emit({ kind: "run", data: { kind, runId: held.runId } });
  };
  return { answer, started, end, builds, trials, trial };
}

export const settled = () => new Promise((resolve) => setTimeout(resolve, 10));
export const ask = {
  name: "Weather",
  summary: "A weather app for Seoul.",
  prompt: "Build a weather app.",
};
