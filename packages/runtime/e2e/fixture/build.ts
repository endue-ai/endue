// The shell page's ?build=1 (#2025, ADR 0952), with ?local-agents: a Codex and a Claude Code
// installed and signed in, and app.build, app.build.read, app.build.drop and app.save answered as
// the core does, one folder per app. A build's run is one of the local agents' runs, so its Stop
// works; `end` sets what the folder holds and how the run ended, and ends the run, which is how the
// desk hears of it. app.trial (ADR 0958) is unsupported, as on the web desk, until a spec answers
// it: then each trial waits until the spec, which opens the page itself, hands back what it saw.
// Never shipped.
import type {
  AppBuildReadResult,
  AppInfo,
  AppTrialParams,
  AppTrialResult,
  BridgeEvent,
  LocalAgent,
  LocalAgentId,
  LocalAgentRun,
  StubHandlers,
} from "@endue-ai/bridge";
import { StubError } from "@endue-ai/bridge";
import type { BrowserBridge } from "../../src/bridge/browser";
import type { BrowserCore } from "../../src/bridge/core";

const agent = (id: LocalAgentId, name: string): LocalAgent =>
  ({ id, name, program: `/opt/${id}/bin/${id}`, home: `/Users/a/.${id}` }) as LocalAgent;
const READY = [agent("codex", "Codex"), agent("claude", "Claude Code")];

type Held = Omit<AppBuildReadResult, "app" | "folder" | "startedAt">;
export type BuildEnd = Pick<AppBuildReadResult, "state" | "files" | "error">;

export interface BuildFake {
  handlers: StubHandlers;
  /** The build of `app` ends: its folder holds `files`, its state is `state`. */
  end(app: string, read: BuildEnd): Promise<void>;
  /** The params of each app.build, in order. */
  started: Array<Record<string, unknown>>;
  /** Answer app.trial from now on: each waits for `tried`. */
  trials(): void;
  /** The params of the trials waiting for an answer, oldest first. */
  waiting(): AppTrialParams[];
  /** Answer the oldest trial waiting. */
  tried(result: AppTrialResult): void;
}

const folderOf = (app: string) => `/Users/a/Library/Application Support/endue/builds/${app}`;

export function buildFake(core: () => BrowserCore, bridge: () => BrowserBridge): BuildFake {
  const held = new Map<string, Held>();
  const started: Array<Record<string, unknown>> = [];
  const waiting: Array<{ params: AppTrialParams; answer: (result: AppTrialResult) => void }> = [];
  let trying = false;
  let runs = 0;
  const emit = (event: BridgeEvent) => core().stub.emit(event);
  const local = () => {
    const agents = bridge().localAgents;
    if (!agents) throw new Error("?build=1 needs ?local-agents");
    return agents;
  };
  const handlers: StubHandlers = {
    "agents.list": () => ({ agents: READY }),
    "app.build": (params) => {
      started.push(structuredClone(params) as never);
      runs += 1;
      const runId = `build-${runs}`;
      const agent = params.agent as LocalAgentId;
      const kept = held.get(params.app);
      held.set(params.app, {
        agent,
        runId,
        state: "running",
        files: params.again ? (kept?.files ?? []) : [],
        skipped: [],
      });
      const run: LocalAgentRun = {
        runId,
        agent,
        caller: "desk.eris",
        prompt: params.prompt,
        cwd: folderOf(params.app),
        access: "agent" as LocalAgentRun["access"],
        state: "running",
        startedAt: "2026-10-28T09:00:00Z",
        text: "",
        tools: 0,
      };
      local().fixture.runs.push(run);
      return { run: structuredClone(run), folder: folderOf(params.app) };
    },
    "app.build.read": ({ app }) => {
      const one = held.get(app);
      if (!one)
        throw Object.assign(new Error(`there is no build of ${app}`), { code: "not_found" });
      return {
        app,
        folder: folderOf(app),
        startedAt: "2026-10-28T09:00:00Z",
        ...structuredClone(one),
      };
    },
    "app.build.drop": ({ app }) => ({ dropped: held.delete(app) }),
    "app.trial": (params) => {
      if (!trying) throw new StubError("unsupported", "this desk cannot open a page");
      return new Promise<AppTrialResult>((answer) => {
        waiting.push({ params: structuredClone(params), answer });
      });
    },
    "app.save": ({ manifest }) => {
      const apps = core().apps;
      const before = apps.find((a) => a.id === manifest.id);
      const revision = (before?.revision ?? 0) + 1;
      const info: AppInfo = {
        id: manifest.id,
        status: "ready",
        enabled: true,
        builtIn: false,
        revision,
        manifest: { ...manifest, version: manifest.version ?? "0.1.0" },
        origin: "made",
      };
      if (before) Object.assign(before, info);
      else apps.push(info);
      emit({
        event: "app.changed",
        data: { app: manifest.id, change: before ? "updated" : "installed", revision },
      } as never);
      return { app: info };
    },
  };
  const end = async (app: string, read: BuildEnd) => {
    const one = held.get(app);
    if (!one) throw new Error(`no build of ${app}`);
    held.set(app, { ...one, ...structuredClone(read) });
    // The desk hears a run's end; what the folder holds and how it ended, it reads.
    await local().stop(one.runId);
  };
  return {
    handlers,
    end,
    started,
    trials: () => {
      trying = true;
    },
    waiting: () => waiting.map((one) => one.params),
    tried: (result) => waiting.shift()?.answer(result),
  };
}
