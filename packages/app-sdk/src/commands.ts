// ctx.commands: the app's side of the core's command registry (bridge cmd.*, ADR 0017). `run`
// is cmd.invoke and waits for cmd.answered; `list` is cmd.list; `tools` is cmd.tools, the agent
// commands the app's grants cover (ADR 0088); `on` answers this app's commands when
// cmd.invoked arrives (with cmd.answer), handing the handler who invoked it, and the desk's requests
// to it (desk.files.visit, ...), which come with no invocation. While a handler serves an
// invocation of an agent, an MCP server or a routine, the app's `proc.spawn` names it
// (`servingNow`, ADR 0692), so the core runs the program within that caller's grants without the
// app passing it; when it cannot tell which of several a spawn serves, it names them all. A handler
// that returns `answerWith(result, shown)` sends where in its window the answer lies and one line
// of it beside the result (ADR 0760); a request the desk sends hears the result alone.
import type {
  BridgeEvent,
  CmdAnsweredData,
  CommandTool,
  ParamsOf,
  ViewFor,
} from "@endue-ai/bridge";
import { type AnswerShown, fitShown, isAnswer } from "./answer-with";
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
  /** The view the run is made for, when a view engine runs a view's action (ADR 0948). */
  view?: ViewFor;
}

/** Whether `from` is an agent (`agent:<id>`) or an MCP server (`mcp:<name>`), never the person. */
export const fromAnAgent = (from: Pick<Invocation, "caller" | "onBehalfOf"> | undefined): boolean =>
  [from?.caller, from?.onBehalfOf].some(
    (caller) => !!caller && (caller.startsWith("agent:") || caller.startsWith("mcp:")),
  );

/** Whether `caller` is confined to its own grants: an agent, an MCP server or a routine. */
const confined = (caller: string | undefined): boolean =>
  !!caller && ["agent:", "mcp:", "routine:"].some((prefix) => caller.startsWith(prefix));

type Handler = (args: unknown, invocation?: Invocation) => unknown;

/**
 * `params` of a bridge call, naming the invocations it serves when it is a `proc.spawn` that names
 * none: `serving[0]` as `invocationId`, and when the SDK cannot tell which of several it serves, the
 * rest as `alsoServing`, so the core runs the program within the grants of all of their callers. The
 * core checks that `invocationId` is pending for the app; naming them only ever narrows what runs.
 */
export const spawnFor = <P>(method: string, params: P, serving: readonly string[]): P => {
  const [invocationId, ...also] = serving;
  if (method !== "proc.spawn" || invocationId === undefined) return params;
  const given = params as { invocationId?: unknown } | undefined;
  if (!given || typeof given !== "object" || given.invocationId !== undefined) return params;
  return { ...given, invocationId, ...(also.length ? { alsoServing: also } : {}) } as P;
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
/** An outcome with what its answer showed, for cmd.answer. */
type Answered = Outcome & { shown?: AnswerShown };

export function commandsFor(
  bridge: Calls,
  /** Resolves once the app has mounted: commands that arrive earlier wait for their handler. */
  mounted: Promise<void>,
) {
  const handlers = new Map<string, Set<Handler>>();
  const waiting = new Map<string, (data: CmdAnsweredData) => void>();
  const early = new Map<string, CmdAnsweredData>();
  /** The invocations of agents, MCP servers and routines the handlers are serving, oldest first. */
  const serving: string[] = [];
  /** While a handler runs before its first await: the invocation it serves, exactly. */
  let current: { invocationId?: string } | undefined;

  const handle = async (
    name: string,
    args: unknown,
    invocation?: Invocation,
  ): Promise<Answered> => {
    if (!handlers.get(name)?.size) await mounted;
    const own = [...(handlers.get(name) ?? [])];
    try {
      if (own.length === 0) throw new CommandFailed(name, "unknown_command", "no handler");
      const results = await Promise.all(own.map((handler) => called(handler, args, invocation)));
      const first = results[0];
      return isAnswer(first)
        ? { ok: true, result: first.result, shown: first.shown }
        : { ok: true, result: first };
    } catch (error) {
      const code = error instanceof CommandFailed ? error.code : "failed";
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, error: { code, message } };
    }
  };

  /** `handler` called with what it serves known exactly until it first awaits. */
  const called = (handler: Handler, args: unknown, invocation?: Invocation): unknown => {
    const before = current;
    const forOne = invocation && (confined(invocation.caller) || confined(invocation.onBehalfOf));
    current = { ...(forOne ? { invocationId: invocation.invocationId } : {}) };
    try {
      return handler(args, invocation);
    } finally {
      current = before;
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
          ...(options?.view ? { view: options.view } : {}),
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
     * The invocations a spawn made now is for. Before a handler's first await, the one it serves
     * exactly (none for the person's command). After it the SDK cannot tell which handler a spawn
     * comes from: every one still served, the newest first, and the core runs the program within
     * the grants of all of their callers at once (ADR 0692). Spawns the app makes for itself
     * meanwhile are made for them too, which only narrows them.
     */
    servingNow: (): string[] => {
      if (current) return current.invocationId ? [current.invocationId] : [];
      return [...serving].reverse();
    },
    /** A request the desk sent by name; with a call id, the answer goes back with it. */
    request: async (name: string, args: unknown): Promise<Outcome> => {
      const { shown: _shown, ...outcome } = await handle(name, args);
      return outcome;
    },
    /** cmd.invoked for this app's commands, cmd.answered for its runs. */
    event: (event: BridgeEvent) => {
      if (event.event === "cmd.invoked") {
        const { invocationId, id, args, caller, approved, onBehalfOf } = event.data;
        const forAgent = confined(caller) || confined(onBehalfOf);
        if (forAgent) serving.push(invocationId);
        void handle(id, args ?? {}, {
          invocationId,
          caller,
          ...(approved ? { approved } : {}),
          ...(onBehalfOf ? { onBehalfOf } : {}),
        }).then((outcome) => {
          if (forAgent) serving.splice(serving.indexOf(invocationId), 1);
          const result = outcome.result;
          const params = outcome.ok
            ? {
                invocationId,
                ...(result === undefined ? {} : { result }),
                ...fitShown(outcome.shown, result !== undefined),
              }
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
