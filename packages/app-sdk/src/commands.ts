// ctx.commands: the app's side of the core's command registry (bridge cmd.*, ADR 0017). `run`
// is cmd.invoke and waits for cmd.answered; `list` is cmd.list; `tools` is cmd.tools, the agent
// commands the app's grants cover (ADR 0088); `on` answers this app's commands when
// cmd.invoked arrives (with cmd.answer), handing the handler who invoked it, and the desk's requests
// to it (desk.files.visit, ...), which come with no invocation. While a handler serves an agent's
// invocation, the app's `proc.spawn` names it (`servingAgent`, ADR 0692), so the core runs the
// program within that agent's grants without the app passing it.
import type { BridgeEvent, CmdAnsweredData, CommandTool, ParamsOf } from "@endue-ai/bridge";
import type { CommandOutcome } from "./protocol";

/** A registered command, as `ctx.commands.list()` returns it. */
export interface CommandInfo {
  id: string;
  title: string;
  keywords: string[];
  /** The caller that provides it: `desk` for the desk's built-ins, else an app id. */
  provider: string;
  description?: string;
}

/** A command that failed: unknown_command, failed or cancelled. */
export class CommandFailed extends Error {
  readonly code: string;

  constructor(name: string, code: string, message: string) {
    super(`${name}: ${code}: ${message}`);
    this.name = "CommandFailed";
    this.code = code;
  }
}

/** Who invoked a command, as cmd.invoked says: absent for a request the desk sends by name. */
export interface Invocation {
  invocationId: string;
  /** The pending invocation can authorize a matching provider operation. */
  approved?: boolean;
  /** `desk` (the person), an app's id, `agent:<id>` or `mcp:<name>`. */
  caller: string;
  /**
   * The caller the invocation was made for, when the caller ran it on another's word (a view an
   * agent opened): a handler that runs commands in turn makes them for this one.
   */
  onBehalfOf?: string;
}

/** Who runs a command, as a handler hears it: the invocation, absent for the desk's requests. */
export type CommandFrom = Invocation;

/** The caller a handler's own runs are made for: whoever the call was ultimately for, unless that is
 * the desk (the person) or the app itself. */
export const madeFor = (
  from: Pick<Invocation, "caller" | "onBehalfOf"> | undefined,
  self: string,
): string | undefined => {
  const asker = from?.onBehalfOf ?? from?.caller;
  return asker && asker !== "desk" && asker !== self ? asker : undefined;
};

/** How a run is made (`ctx.commands.run`). */
export interface RunOptions {
  /** The caller the run is made for; the app's own when absent or `desk`. */
  onBehalfOf?: string;
}

/** Whether `from` is an agent (`agent:<id>`) or an MCP server (`mcp:<name>`), never the person. */
export const fromAnAgent = (from: Pick<Invocation, "caller" | "onBehalfOf"> | undefined): boolean =>
  [from?.caller, from?.onBehalfOf].some(
    (caller) => !!caller && (caller.startsWith("agent:") || caller.startsWith("mcp:")),
  );

type Handler = (args: unknown, invocation?: Invocation) => unknown;

/**
 * `params` of a bridge call, naming `invocationId` when it is a `proc.spawn` that names none: the
 * invocation of an agent's command the app is serving. The core checks that it is pending for the
 * app; it only ever narrows what runs.
 */
export const spawnFor = <P>(method: string, params: P, invocationId: string | undefined): P => {
  if (method !== "proc.spawn" || invocationId === undefined) return params;
  const given = params as { invocationId?: unknown } | undefined;
  if (!given || typeof given !== "object" || given.invocationId !== undefined) return params;
  return { ...given, invocationId } as P;
};

export interface AppCommands {
  /**
   * Answer a command this app provides, or a request the desk sends it, by name. The handler
   * hears who invoked it (cmd.invoked); a request the desk sends has no invocation.
   */
  on(name: string, handler: Handler): () => void;
  /**
   * Run any registered command (needs a `cmd:invoke` grant covering it) and get its answer. With
   * `onBehalfOf`, the run is made for that caller (a view an agent opened): the core checks it too
   * and holds an agent's irreversible call for the person, so it only ever narrows what runs.
   */
  run<T = unknown>(name: string, args?: Record<string, unknown>, options?: RunOptions): Promise<T>;
  list(): Promise<CommandInfo[]>;
  /** The commands offered to agents as tools that this app's grants cover (cmd.tools). */
  tools(query?: string): Promise<CommandTool[]>;
}

/** The bridge calls the commands need, as the app makes them. */
interface Calls {
  call(method: "cmd.invoke", params: ParamsOf<"cmd.invoke">): Promise<{ invocationId: string }>;
  call(
    method: "cmd.list",
    params: ParamsOf<"cmd.list">,
  ): Promise<{
    commands: Array<{
      id: string;
      title: string;
      keywords?: string[];
      provider: string;
      description?: string;
    }>;
  }>;
  call(method: "cmd.answer", params: ParamsOf<"cmd.answer">): Promise<unknown>;
  call(method: "cmd.tools", params: ParamsOf<"cmd.tools">): Promise<{ tools: CommandTool[] }>;
}

type Outcome = Omit<CommandOutcome, "call">;

export function commandsFor(
  bridge: Calls,
  /** Resolves once the app has mounted: commands that arrive earlier wait for their handler. */
  mounted: Promise<void>,
) {
  const handlers = new Map<string, Set<Handler>>();
  const waiting = new Map<string, (data: CmdAnsweredData) => void>();
  const early = new Map<string, CmdAnsweredData>();
  /** The agents' invocations the handlers are serving, oldest first. */
  const serving: string[] = [];

  const handle = async (name: string, args: unknown, invocation?: Invocation): Promise<Outcome> => {
    if (!handlers.get(name)?.size) await mounted;
    const own = [...(handlers.get(name) ?? [])];
    try {
      if (own.length === 0) throw new CommandFailed(name, "unknown_command", "no handler");
      const results = await Promise.all(own.map((handler) => handler(args, invocation)));
      return { ok: true, result: results[0] };
    } catch (error) {
      const code = error instanceof CommandFailed ? error.code : "failed";
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: { code, message } };
    }
  };

  const answered = (name: string, data: CmdAnsweredData) => {
    if (data.ok) return data.result;
    throw new CommandFailed(name, data.error?.code ?? "failed", data.error?.message ?? "");
  };

  const api: AppCommands = {
    on: (name, handler) => {
      const set = handlers.get(name) ?? new Set();
      set.add(handler);
      handlers.set(name, set);
      return () => set.delete(handler);
    },
    run: async <T>(name: string, args?: Record<string, unknown>, options?: RunOptions) => {
      let invocationId: string;
      const made = options?.onBehalfOf;
      try {
        ({ invocationId } = await bridge.call("cmd.invoke", {
          id: name,
          ...(args ? { args } : {}),
          scope: { permission: "cmd:invoke", ids: [name] },
          ...(made && made !== "desk" ? { onBehalfOf: made } : {}),
        }));
      } catch (error) {
        const code = (error as { code?: string }).code;
        const message = error instanceof Error ? error.message : String(error);
        throw new CommandFailed(
          name,
          code === "not_found" ? "unknown_command" : (code ?? "failed"),
          message,
        );
      }
      const data =
        early.get(invocationId) ??
        (await new Promise<CmdAnsweredData>((resolve) => waiting.set(invocationId, resolve)));
      early.delete(invocationId);
      return answered(name, data) as T;
    },
    list: async () => {
      const { commands } = await bridge.call("cmd.list", {
        scope: { permission: "cmd:invoke", ids: ["*"] },
      });
      return commands.map((c) => ({
        id: c.id,
        title: c.title,
        keywords: c.keywords ?? [],
        provider: c.provider,
        ...(c.description ? { description: c.description } : {}),
      }));
    },
    tools: async (query) => (await bridge.call("cmd.tools", query ? { query } : {})).tools,
  };

  return {
    api,
    /**
     * The agent's invocation a spawn made now is for: the newest one a handler is still serving.
     * Spawns the app makes for itself meanwhile are made for it too, which only narrows them.
     */
    servingAgent: (): string | undefined => serving.at(-1),
    /** A request the desk sent by name; with a call id, the answer goes back with it. */
    request: (name: string, args: unknown) => handle(name, args),
    /** cmd.invoked for this app's commands, cmd.answered for its runs. */
    event: (event: BridgeEvent) => {
      if (event.event === "cmd.invoked") {
        const { invocationId, id, args, caller, approved, onBehalfOf } = event.data;
        const forAgent = fromAnAgent({ caller, ...(onBehalfOf ? { onBehalfOf } : {}) });
        if (forAgent) serving.push(invocationId);
        void handle(id, args ?? {}, {
          invocationId,
          caller,
          ...(approved ? { approved } : {}),
          ...(onBehalfOf ? { onBehalfOf } : {}),
        }).then((outcome) => {
          if (forAgent) serving.splice(serving.indexOf(invocationId), 1);
          const params = outcome.ok
            ? { invocationId, ...(outcome.result === undefined ? {} : { result: outcome.result }) }
            : {
                invocationId,
                error: {
                  code:
                    outcome.error?.code === "cancelled"
                      ? ("cancelled" as const)
                      : ("failed" as const),
                  message: outcome.error?.message ?? "failed",
                },
              };
          return bridge.call("cmd.answer", params).catch(() => {});
        });
      } else if (event.event === "cmd.answered") {
        const resolve = waiting.get(event.data.invocationId);
        if (resolve) {
          waiting.delete(event.data.invocationId);
          resolve(event.data);
        } else {
          early.set(event.data.invocationId, event.data);
        }
      }
    },
  };
}
