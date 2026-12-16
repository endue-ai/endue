/**
 * The agent programs on this computer as commands (ADR 0110), and so as Eris's tools (ADR 0088,
 * 0089): she lists the agents and their sessions, finds the ones that hold a piece of work, reads
 * one, imports them, hands one agent a piece of work, or several at once (dispatch), and reads how
 * the work went. Work she hands over runs read-only, except desk.agents.work, which continues a
 * session with agent access once the person approved it. An agent's call is named to the core
 * (`invocationId`), so its run is that agent's, confined to its grants (ADR 0665). The commands are
 * the runtime's own (`desk`), so they are there whatever apps are on.
 */
import type { CommandRisk, LocalAgentId, LocalAgentRun } from "@endue-ai/bridge";
import type { LocalAgentsBridge, LocalAsk } from "../bridge/types";
import type { CommandCaller } from "../commands";
import { CommandError } from "../commands";
import type { ShellCtx } from "../shell/context";
import {
  askAndWait,
  ENDED,
  listedAnswer,
  messageAnswer,
  replyGist,
  runAnswer,
  sessionAnswer,
} from "./local-agent-answers";
import { findSessions } from "./local-agent-find";
import {
  askArgs,
  dispatchArgs,
  type Fields,
  findArgs,
  importArgs,
  schemas,
  sessionsArgs,
  transcriptArgs,
  workArgs,
} from "./local-agent-schemas";
import { limitsArgs, reporterArgs, usageArgs, usageSchemas } from "./local-agent-usage";
import { applyRunStep, isLocalAgent, selectLocalAgent } from "./local-agents";
import { LOCAL_VIEW } from "./local-ids";

export { askAndWait } from "./local-agent-answers";

/** How long a tool waits for a run before it answers that the run goes on. */
export const WAIT_MS = 240_000;

export interface LocalCommandOptions {
  /** How long ask and dispatch wait for a run (WAIT_MS). */
  waitMs?: number;
}

export function defineLocalAgentCommands(
  ctx: ShellCtx,
  options: LocalCommandOptions = {},
): () => void {
  // A desk without local agents (a host with no core, the fixtures) offers none of these tools.
  if (!ctx.bridge.localAgents) return () => undefined;
  const { commands } = ctx.runtime;
  const waitMs = options.waitMs ?? WAIT_MS;
  const local = (): LocalAgentsBridge => {
    const bridge = ctx.bridge.localAgents;
    if (!bridge) throw new CommandError("failed", "this desk has no local agents");
    return bridge;
  };
  /** One of the reporter's calls, where this desk has it. */
  const reporter = <K extends "reporterPlan" | "reporterInstall" | "reporterRemove">(key: K) => {
    const call = local()[key];
    if (!call) throw new CommandError("failed", "this desk has no limits reporter");
    return call.bind(local()) as NonNullable<LocalAgentsBridge[K]>;
  };
  /** Mark the runs Eris hands out, so the agent's screen says who asked. */
  const mark = (from: CommandCaller, run: LocalAgentRun) => {
    ctx.store.set((s) => ({
      localRuns: applyRunStep(s.localRuns, {
        runId: run.runId,
        agent: run.agent,
        kind: "started",
        run,
      }),
      ...(from.caller === "agent:eris"
        ? { erisRuns: [run.runId, ...s.erisRuns].slice(0, 50) }
        : {}),
    }));
  };
  /** Hand `task` over as `from` asked it: read-only unless it is desk.agents.work's, and named to
   * the core as `from`'s invocation, so the run is the invoking agent's (ADR 0665). */
  const work = async (from: CommandCaller, task: LocalAsk) => {
    const bridge = local();
    const watching: LocalAgentsBridge = {
      ...bridge,
      ask: async (ask) => {
        const started = await bridge.ask(ask);
        mark(from, started);
        return started;
      },
    };
    const ask: LocalAsk = {
      ...task,
      access: task.access === "agent" ? "agent" : "read-only",
      ...(from.invocationId ? { invocationId: from.invocationId } : {}),
    };
    return runAnswer(await askAndWait(watching, ask, waitMs));
  };

  const define = (
    id: string,
    title: string,
    keywords: string[],
    spec: { description: string; args: Fields; readOnly?: boolean; risk?: CommandRisk },
    run: (args: unknown, from: CommandCaller) => unknown,
    gist?: (result: unknown) => string | undefined,
  ) =>
    commands.define(id, {
      title,
      keywords: ["agent", "local", "claude", "codex", "에이전트", ...keywords],
      owner: "desk",
      run,
      ...(gist ? { gist } : {}),
      agent: {
        description: spec.description,
        args: spec.args,
        ...(spec.readOnly ? { readOnly: true } : {}),
        // What may change files waits for the person (ADR 0078, 0464).
        ...(spec.risk ? { irreversible: true, risk: spec.risk } : {}),
      },
    });

  const offs = [
    // Ends a run that is going on, for an app that shows what runs (Ports, ADR 0520). A run is the
    // person's to end, so no agent is offered it.
    commands.define("desk.agents.stop", {
      title: "Local agents: stop a run",
      keywords: ["agent", "local", "run", "stop", "cancel", "에이전트", "중지"],
      owner: "desk",
      run: async (args) => {
        const runId = (args as { runId?: unknown } | undefined)?.runId;
        if (typeof runId !== "string" || runId === "")
          throw new CommandError("failed", "give the run's runId, as desk.agents.runs lists it");
        const run = (await local().runs()).find((one) => one.runId === runId);
        if (!run) throw new CommandError("failed", `${runId} is not a run this desk keeps`);
        if (ENDED.has(run.state)) throw new CommandError("failed", `${runId} has already ended`);
        return runAnswer(await local().stop(runId));
      },
    }),
    commands.define("desk.agents.open", {
      title: "Local agents: open an agent's screen",
      keywords: ["agent", "local", "claude", "codex", "sessions", "에이전트", "세션"],
      owner: "desk",
      run: (args) => {
        const { agent, session } = (args ?? {}) as { agent?: unknown; session?: unknown };
        const first = ctx.store.get().localAgents[0]?.id;
        const id = typeof agent === "string" && isLocalAgent(agent) ? agent : first;
        if (!id) throw new CommandError("failed", "no agent program was found on this computer");
        // The task panel's Open session (ADR 0763): the screen shows that session.
        selectLocalAgent(ctx, id, typeof session === "string" && session ? session : undefined);
        return { agent: id, window: `${LOCAL_VIEW}${id}` };
      },
      // Eris opens an agent's screen when the person wants to see it, never to send it work
      // (ADR 0770): desk.agents.ask and work send straight to the agent.
      agent: schemas.open,
    }),
    define(
      "desk.agents.list",
      "Local agents: list them",
      ["list", "found"],
      schemas.list,
      async () => ({
        agents: (await local().list()).map((a) => ({
          id: a.id,
          name: a.name,
          canRun: Boolean(a.program),
          sessions: a.sessions,
          archived: a.archived,
          imported: a.imported,
          running: a.running,
          ...(a.version ? { version: a.version } : {}),
        })),
      }),
    ),
    define(
      "desk.agents.sessions",
      "Local agents: list an agent's sessions",
      ["sessions", "history", "세션"],
      schemas.sessions,
      async (args) => {
        const { agent, from, query, limit } = sessionsArgs(args);
        const page = await local().sessions(agent, { from, limit, ...(query ? { query } : {}) });
        return { sessions: page.sessions.map(sessionAnswer), total: page.total };
      },
    ),
    define(
      "desk.agents.find-session",
      "Local agents: find the sessions that hold a piece of work",
      ["find", "session", "continue", "resume", "세션 찾기", "이어서"],
      schemas.find,
      async (args) => {
        const ask = findArgs(args);
        const running = new Set(
          ctx.store
            .get()
            .localRuns.filter((run) => run.state === "running" && run.sessionId)
            .map((run) => run.sessionId as string),
        );
        return findSessions(local(), ask, ctx.wall(), running);
      },
    ),
    define(
      "desk.agents.transcript",
      "Local agents: read a session",
      ["read", "transcript", "대화"],
      schemas.transcript,
      async (args) => {
        const { agent, sessionId, limit } = transcriptArgs(args);
        const read = await local().transcript(agent, sessionId, limit);
        return {
          session: sessionAnswer(read.session),
          messages: read.messages.map(messageAnswer),
          truncated: read.truncated,
        };
      },
    ),
    define(
      "desk.agents.import",
      "Local agents: import sessions into the desk",
      ["import", "archive", "가져오기"],
      schemas.import,
      async (args) => {
        const { agent, from } = importArgs(args);
        return local().import(agent, from);
      },
    ),
    define(
      "desk.agents.ask",
      "Local agents: hand an agent work",
      ["ask", "work", "task", "작업"],
      schemas.ask,
      (args, from) => work(from, askArgs(args)),
      // The agent's reply, first line, rides her thread back and shows by its face (ADR 0770).
      replyGist,
    ),
    define(
      "desk.agents.work",
      "Local agents: continue a session with changes",
      ["work", "continue", "change files", "이어서 작업"],
      schemas.work,
      (args, from) => work(from, workArgs(args)),
      replyGist,
    ),
    define(
      "desk.agents.dispatch",
      "Local agents: hand several agents work at once",
      ["dispatch", "parallel", "orchestrate"],
      schemas.dispatch,
      async (args, from) => ({
        results: await Promise.all(
          dispatchArgs(args).map((task) =>
            work(from, task).catch((error: unknown) => ({
              agent: task.agent,
              state: "failed" as const,
              error: error instanceof Error ? error.message : String(error),
            })),
          ),
        ),
      }),
    ),
    define(
      "desk.agents.runs",
      "Local agents: the work handed over",
      ["runs", "results", "status"],
      schemas.runs,
      async (args) => {
        const agent = (args as { agent?: unknown } | undefined)?.agent;
        const id: LocalAgentId | undefined =
          typeof agent === "string" && isLocalAgent(agent) ? agent : undefined;
        return { runs: (await local().runs(id)).slice(0, 20).map(listedAnswer) };
      },
    ),
    define(
      "desk.agents.accounts",
      "Local agents: their accounts",
      ["accounts", "usage", "계정"],
      usageSchemas.accounts,
      async () => {
        const read = local().accounts;
        if (!read) throw new CommandError("failed", "this desk does not read the agents' accounts");
        return { accounts: await read() };
      },
    ),
    define(
      "desk.agents.usage",
      "Local agents: the tokens they used",
      ["usage", "tokens", "사용량"],
      usageSchemas.usage,
      async (args) => {
        const ask = usageArgs(args);
        const read = local().usage;
        if (!read) throw new CommandError("failed", "this desk does not count the agents' usage");
        return read(ask);
      },
    ),
    define(
      "desk.agents.limits",
      "Local agents: their limit windows",
      ["limits", "quota", "rate", "한도"],
      usageSchemas.limits,
      async (args) => {
        const ask = limitsArgs(args);
        const read = local().limits;
        if (!read) throw new CommandError("failed", "this desk does not read the agents' limits");
        return { limits: await read(ask) };
      },
    ),
    define(
      "desk.agents.reporter",
      "Local agents: the limits reporter's plan",
      ["limits", "reporter", "status line", "한도"],
      usageSchemas.reporter,
      async (args) => {
        const { agent, account } = reporterArgs(args);
        return reporter("reporterPlan")(agent, account);
      },
    ),
    // The person's own: they change a program's settings file, so they are not agents' tools.
    commands.define("desk.agents.reporter-install", {
      title: "Local agents: install the limits reporter",
      keywords: ["limits", "reporter", "status line", "한도"],
      owner: "desk",
      run: async (args) => {
        const { agent, account, before } = reporterArgs(args, true);
        return reporter("reporterInstall")(agent, account, before);
      },
    }),
    commands.define("desk.agents.reporter-remove", {
      title: "Local agents: remove the limits reporter",
      keywords: ["limits", "reporter", "status line", "한도"],
      owner: "desk",
      run: async (args) => {
        const { agent, account } = reporterArgs(args);
        return reporter("reporterRemove")(agent, account);
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
