/**
 * The desk's side of the command registry (ADR 0017). The registry is the core's (bridge cmd.*):
 * the runtime registers its built-in commands there as `desk` while the policy app that owns each
 * is on, answers their cmd.invoked events, and runs every command, its own or an app's, with
 * cmd.invoke. Keys and the palette read a mirror of the registry kept current from cmd.changed.
 */
import type { BridgeClient, BridgeEvent, CmdAnsweredData, CommandRisk } from "@endue-ai/bridge";
import { keywordsParam } from "./keywords";

/** Who runs a command: an app by id, or the person (keys, the palette's runs for them) when absent. */
export interface CommandCaller {
  caller?: string;
  /** The core verified the named file came from a person's choice. */
  fileOpenGranted?: boolean;
  /** The core verified the install is an official app the person asked for (ADR 0901). */
  officialAsked?: boolean;
  /** The core verified the person's own words asked this update or removal of apps (ADR 0929). */
  appsAsked?: boolean;
  /**
   * The core's pending invocation this call answers, when another caller invoked it: a request
   * made for that caller names it (`agents.ask`'s `invocationId`, as an app's `proc.spawn` does).
   */
  invocationId?: string;
}

/** The longest gist a cmd.answer takes (`CmdGist`, ADR 0760), cut with an ellipsis past it. */
const GIST_MAX = 40;
const clip = (text: string) => {
  const chars = [...text];
  return chars.length > GIST_MAX ? `${chars.slice(0, GIST_MAX - 1).join("")}…` : text;
};

export type CommandHandler = (args: unknown, from: CommandCaller) => unknown;

export interface CommandSpec {
  /** Its title, or a function read at each registration: a title in the desk's language (ADR 0250). */
  title: string | (() => string);
  keywords?: string[];
  /** The policy app the command belongs to; `desk` is the runtime itself and is always on. */
  owner: string;
  run: CommandHandler;
  /** What agents read of the command when it is one of their tools (ADR 0088). */
  agent?: AgentSpec;
  description?: string;
  argsSchema?: Record<string, unknown>;
  resultSchema?: Record<string, unknown>;
  /** Marks an irreversible command independently of whether it is offered to agents. */
  irreversible?: boolean;
  /** What an irreversible command risks; the core ignores it on any other (ADR 0464). */
  risk?: CommandRisk;
  /**
   * The built-in that undoes this one (ADR 0077): an ok answer lands on the desk's undo stack, and
   * cmd.undo runs it with `{ args, result }`.
   */
  undo?: string;
  /**
   * One line of what an ok answer found or did, which its cmd.answer gives as `gist` (ADR 0760),
   * so Eris's threads and her card show it: an agent's reply, for an ask (ADR 0770).
   */
  gist?: (result: unknown) => string | undefined;
}

/** A built-in command as agents' tool: what it does, its args and answer, and whether it only reads. */
export interface AgentSpec {
  description: string;
  args?: Record<string, unknown>;
  result?: Record<string, unknown>;
  readOnly?: boolean;
  irreversible?: boolean;
  risk?: CommandRisk;
}

export interface CommandInfo {
  id: string;
  title: string;
  keywords: string[];
  /** The caller that provides it: `desk` for built-ins, else an app id. */
  provider: string;
  /** It answers data and changes nothing the person keeps. */
  readOnly?: boolean;
  /** An agent's call waits for approval. */
  irreversible?: boolean;
  /**
   * What running it takes first: `args` a person can type or pick (the palette asks for each),
   * `structure` a list or an object only a key or an agent can give. Absent: it runs as it is.
   */
  needs?: "args" | "structure";
  /** What it takes, as its provider described it: the line asks a person for the values. */
  argsSchema?: Record<string, unknown>;
}

/** Types a person cannot type: a list or a structure of args. */
const UNTYPED = new Set(["array", "object"]);

/** What a command's argsSchema asks before it runs, as `CommandInfo.needs` says it. */
export function needsOf(schema: Record<string, unknown> | undefined): CommandInfo["needs"] {
  const required = schema?.required;
  if (!Array.isArray(required) || required.length === 0) return undefined;
  const props = (schema?.properties ?? {}) as Record<string, { type?: unknown } | undefined>;
  const typed = required.every((name) => {
    const type = props[String(name)]?.type;
    return !(Array.isArray(type) ? type : [type]).some((t) => UNTYPED.has(String(t)));
  });
  return typed ? "args" : "structure";
}

export type CommandErrorCode = "unknown_command" | "failed" | "cancelled";

export class CommandError extends Error {
  readonly code: CommandErrorCode;

  constructor(code: CommandErrorCode, message: string) {
    super(message);
    this.name = "CommandError";
    this.code = code;
  }
}

export interface CommandRun {
  id: string;
  args: unknown;
  ok: boolean;
}

/** A built-in the core asked this desk to run: which, with what, and who asked. */
export interface AskedRun {
  id: string;
  args: unknown;
  caller: string;
}

/** Told of an asked run as it starts; what it returns hears the command's answer. */
export type RunWatcher = (run: AskedRun) => ((result: unknown) => void) | undefined;

const DESK = "desk";
/** How many answers nobody waits for yet are kept, and runs not answered: most never will be. */
const KEPT = 64;
const ALL = { permission: "cmd:invoke" as const, ids: ["*"] };

/** Put `value` in `map`, and take its oldest entry out once it holds more than `KEPT`. */
function keep<T>(map: Map<string, T>, key: string, value: T): void {
  map.set(key, value);
  const [oldest] = map.keys();
  if (map.size > KEPT && oldest) map.delete(oldest);
}

type Waiter = { resolve(data: CmdAnsweredData): void };

export class Commands {
  readonly #bridge: BridgeClient;
  readonly #builtIn = new Map<string, CommandSpec>();
  /** Registration payloads the core holds for the desk, by id. */
  readonly #registered = new Map<string, string>();
  #active: ReadonlySet<string> = new Set([DESK]);
  /** The core's registry as last listed. */
  #known = new Map<string, CommandInfo>();
  readonly #waiting = new Map<string, Waiter>();
  /** Answers that arrived before cmd.invoke's own answer named their invocation. */
  readonly #early = new Map<string, CmdAnsweredData>();
  readonly #forwarding = new Map<string, number>();
  readonly #listeners = new Set<(run: CommandRun) => void>();
  readonly #watchers = new Set<RunWatcher>();
  readonly #appWatchers = new Set<RunWatcher>();
  /** What hears the answer of each app's run that goes on, by invocation. */
  readonly #appRuns = new Map<string, ReturnType<RunWatcher>[]>();
  readonly #changes = new Set<() => void>();
  #chain: Promise<void> = Promise.resolve();
  #queued = false;
  readonly #off: () => void;

  constructor(bridge: BridgeClient) {
    this.#bridge = bridge;
    this.#off = bridge.onEvent((event) => this.#onEvent(event));
  }

  /** A built-in command, provided by the desk while `owner` is on. Returns a function that removes it. */
  define(id: string, spec: CommandSpec): () => void {
    this.#builtIn.set(id, spec);
    this.#schedule();
    return () => {
      if (this.#builtIn.get(id) !== spec) return;
      this.#builtIn.delete(id);
      this.#schedule();
    };
  }

  /** The apps that are on: their built-in commands are registered, the others unregistered. */
  setActive(apps: Iterable<string>): void {
    this.#active = new Set([DESK, ...apps]);
    this.#schedule();
  }

  /** Register again each built-in whose title is now another (the desk's language changed). */
  retitle(): void {
    this.#schedule();
  }

  has(id: string): boolean {
    return this.#known.has(id);
  }

  /** Whether the registered command `id` only reads (`readOnly`): answers data, changes nothing. */
  readOnly(id: string): boolean {
    return this.#known.get(id)?.readOnly === true;
  }

  /**
   * Watch the built-ins the core asks this desk to run, whoever asked (the person, an app, an
   * agent as `agent:<id>`): Eris's errands read which window a command of hers names (ADR 0271).
   */
  watchRuns(watcher: RunWatcher): () => void {
    this.#watchers.add(watcher);
    return () => this.#watchers.delete(watcher);
  }

  /** Watch the commands the core asks an app to run, as `watchRuns` does the desk's own (ADR 0954). */
  watchApps(watcher: RunWatcher): () => void {
    this.#appWatchers.add(watcher);
    return () => this.#appWatchers.delete(watcher);
  }

  /** Every registered command, by id, as the core listed it last. */
  list(): CommandInfo[] {
    return [...this.#known.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  providerOf(id: string): string | undefined {
    return this.#known.get(id)?.provider;
  }

  /** Resolves once the registry and the mirror have caught up with every change asked for. */
  async settled(): Promise<void> {
    let chain: Promise<void>;
    do {
      chain = this.#chain;
      await chain;
    } while (chain !== this.#chain || this.#queued);
  }

  /**
   * Run a command and await its answer. An alias can forward its authenticated agent caller.
   * `started` hears the invocation's id once the desk let it start.
   */
  async run(
    id: string,
    args?: unknown,
    caller?: string,
    started?: (invocationId: string) => void,
  ): Promise<unknown> {
    let ok = false;
    try {
      const answer = await this.#invoke(id, args, caller, started);
      if (!answer.ok) {
        const code = answer.error?.code === "cancelled" ? "cancelled" : "failed";
        throw new CommandError(code, `${id}: ${answer.error?.message ?? "failed"}`);
      }
      ok = true;
      return answer.result;
    } finally {
      for (const listener of this.#listeners) listener({ id, args, ok });
    }
  }

  /** Hear every command the desk ran, for history. */
  onRun(listener: (run: CommandRun) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Registry changes, including apps enabled or disabled while settings is open. */
  onChange(listener: () => void): () => void {
    this.#changes.add(listener);
    return () => this.#changes.delete(listener);
  }

  dispose(): void {
    this.#off();
  }

  async stack(method: "cmd.undo" | "cmd.redo") {
    const result = await this.#bridge.call(method, { scope: ALL });
    if (result.invocationId) {
      const answer = await this.#answerFor(result.invocationId);
      if (!answer.ok) throw new CommandError("failed", answer.error?.message ?? "Undo failed");
    }
    return result.undone;
  }

  async #invoke(
    id: string,
    args: unknown,
    caller?: string,
    started?: (invocationId: string) => void,
  ): Promise<CmdAnsweredData> {
    const objectArgs =
      typeof args === "object" && args !== null && !Array.isArray(args)
        ? { args: args as Record<string, unknown> }
        : {};
    const key = caller ? `${caller}/${id}` : "";
    if (key) this.#forwarding.set(key, (this.#forwarding.get(key) ?? 0) + 1);
    try {
      const { invocationId } = await this.#bridge.call(
        "cmd.invoke",
        { id, ...objectArgs, scope: { permission: "cmd:invoke", ids: [id] } },
        caller ? { caller } : {},
      );
      started?.(invocationId);
      return this.#answerFor(invocationId);
    } catch (error) {
      const code = (error as { code?: string }).code;
      throw new CommandError(
        code === "not_found" || code === "unsupported" ? "unknown_command" : "failed",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      if (key) {
        const pending = (this.#forwarding.get(key) ?? 1) - 1;
        if (pending > 0) this.#forwarding.set(key, pending);
        else this.#forwarding.delete(key);
      }
    }
  }

  #answerFor(invocationId: string): Promise<CmdAnsweredData> {
    const early = this.#early.get(invocationId);
    if (early) {
      this.#early.delete(invocationId);
      return Promise.resolve(early);
    }
    return new Promise((resolve) => this.#waiting.set(invocationId, { resolve }));
  }

  #onEvent(event: BridgeEvent): void {
    switch (event.event) {
      case "cmd.changed":
        this.#schedule();
        break;
      case "cmd.invoked": {
        const { id, invocationId, args, caller, fileOpenGranted, officialAsked, appsAsked } =
          event.data;
        const spec = this.#builtIn.get(id);
        if (spec && this.#registered.has(id)) {
          const ends = [...this.#watchers].map((watch) => watch({ id, args, caller }));
          const heard = (result: unknown) => {
            for (const end of ends) end?.(result);
          };
          const from =
            caller === DESK
              ? {}
              : {
                  caller,
                  invocationId,
                  ...(fileOpenGranted ? { fileOpenGranted } : {}),
                  ...(officialAsked ? { officialAsked } : {}),
                  ...(appsAsked ? { appsAsked } : {}),
                };
          void this.#answer(invocationId, spec, args, from, heard);
        } else if (!spec && this.#appWatchers.size > 0) {
          const ends = [...this.#appWatchers].map((watch) => watch({ id, args, caller }));
          if (ends.some(Boolean)) keep(this.#appRuns, invocationId, ends);
        }
        break;
      }
      case "cmd.answered": {
        const ends = this.#appRuns.get(event.data.invocationId) ?? [];
        this.#appRuns.delete(event.data.invocationId);
        if (event.data.ok) for (const end of ends) end?.(event.data.result);
        const waiter = this.#waiting.get(event.data.invocationId);
        if (waiter) {
          this.#waiting.delete(event.data.invocationId);
          waiter.resolve(event.data);
        } else if (
          event.data.caller === DESK ||
          this.#forwarding.has(`${event.data.caller}/${event.data.id}`)
        ) {
          keep(this.#early, event.data.invocationId, event.data);
        }
        break;
      }
    }
  }

  async #answer(
    invocationId: string,
    spec: CommandSpec,
    args: unknown,
    from: CommandCaller,
    heard: (result: unknown) => void,
  ) {
    try {
      const result = await spec.run(args ?? {}, from);
      heard(result);
      const gist = result === undefined ? undefined : spec.gist?.(result)?.trim();
      await this.#bridge.call("cmd.answer", {
        invocationId,
        ...(result === undefined ? {} : { result }),
        ...(gist ? { gist: clip(gist) } : {}),
      });
    } catch (error) {
      const code =
        error instanceof CommandError && error.code === "cancelled" ? "cancelled" : "failed";
      const message = error instanceof Error ? error.message : String(error);
      await this.#bridge
        .call("cmd.answer", { invocationId, error: { code, message } })
        .catch(() => {});
    }
  }

  /** Queue one pass of register/unregister and re-listing; passes run one after another. */
  #schedule(): void {
    if (this.#queued) return;
    this.#queued = true;
    this.#chain = this.#chain.then(async () => {
      this.#queued = false;
      await this.#sync();
    });
  }

  /**
   * One pass: the calls of each step go out together, not one after another. At start the listed
   * policy apps bring dozens of built-ins while the app frames load, and one call waiting for
   * the answer of the one before took the core's round trip that many times.
   */
  async #sync(): Promise<void> {
    const gone = [...this.#registered.keys()].filter((id) => {
      const spec = this.#builtIn.get(id);
      return !(spec && this.#active.has(spec.owner));
    });
    for (const id of gone) this.#registered.delete(id);
    await Promise.all(
      gone.map((id) => this.#bridge.call("cmd.unregister", { id }).catch(() => {})),
    );
    const due = [...this.#builtIn].filter(([, spec]) => this.#active.has(spec.owner));
    await Promise.all(
      due.map(async ([id, spec]) => {
        const agent = spec.agent;
        const description = agent?.description ?? spec.description;
        const argsSchema = agent?.args ?? spec.argsSchema;
        const resultSchema = agent?.result ?? spec.resultSchema;
        const params = {
          id,
          title: titleOf(spec),
          ...keywordsParam(id, spec.keywords),
          ...(agent ? { agent: true } : {}),
          ...(description ? { description } : {}),
          ...(argsSchema ? { argsSchema } : {}),
          ...(resultSchema ? { resultSchema } : {}),
          ...(agent?.readOnly ? { readOnly: true } : {}),
          ...(spec.irreversible || agent?.irreversible ? { irreversible: true } : {}),
          ...((agent?.risk ?? spec.risk) ? { risk: agent?.risk ?? spec.risk } : {}),
          ...(spec.undo ? { undo: spec.undo } : {}),
        };
        const signature = JSON.stringify(params);
        if (this.#registered.get(id) === signature) return;
        // A core without cmd.* (an older one, a bare stub) leaves the command unregistered.
        const ok = await this.#bridge.call("cmd.register", params).then(
          () => true,
          () => false,
        );
        if (ok) this.#registered.set(id, signature);
      }),
    );
    const listed = await this.#bridge.call("cmd.list", { scope: ALL }).catch(() => undefined);
    if (!listed) return;
    this.#known = new Map(
      listed.commands.map((c) => [
        c.id,
        {
          id: c.id,
          title: c.title,
          keywords: c.keywords ?? [],
          provider: c.provider,
          ...(c.readOnly ? { readOnly: true } : {}),
          ...(c.irreversible ? { irreversible: true } : {}),
          ...(needsOf(c.argsSchema) ? { needs: needsOf(c.argsSchema) } : {}),
          ...(c.argsSchema ? { argsSchema: c.argsSchema } : {}),
        },
      ]),
    );
    for (const listener of this.#changes) listener();
  }
}

const titleOf = (spec: CommandSpec): string =>
  typeof spec.title === "function" ? spec.title() : spec.title;
