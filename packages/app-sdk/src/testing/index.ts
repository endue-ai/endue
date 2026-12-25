// Test harness for app authors: a fake runtime speaking the real protocol, over memory,
// with a mock bridge. No browser needed.
import {
  BridgeClient,
  type BridgeEvent,
  type BridgeMethod,
  type BridgeRequest,
  browserStub,
  type CmdAnsweredData,
  type CmdAnswerParams,
  type CommandContribution,
  type ErrorCode,
  type Grant,
  type Item,
  type ItemSource,
  type Language,
  type LogEntry,
  type MessageCatalog,
  type ParamsOf,
  type Permission,
  type PermPromptData,
  type ResultOf,
  type StubDatabase,
  StubError,
  type StubFiles,
  type StubHandlers,
  type StubSurface,
  stubCommands,
  type UiSurfaceStateResult,
} from "@endue-ai/bridge";
import type { AppMessage, HostMessage, KeyPress, ThemeState, Transport } from "../protocol";
import { type TestDnd, testDnd } from "./dnd";
import { unnamedView } from "./view-engines";

export type { TestDnd, TestDrag, TestDropInput } from "./dnd";
// Byte checks for file apps that edit (ADR 0071); dependency-free, so plain Node imports the file.
export { assertMinimalEdit, assertRoundTrip, type BytesLike, type EditSpan } from "./round-trip";

export interface TestHostOptions {
  appId: string;
  /** Which of the app's windows the page is (ctx.instance, ADR 0212); the app id by default. */
  instance?: string;
  /** State the runtime hands the app at init, as after a reload. */
  state?: unknown;
  /**
   * What the app kept with ui.surface.state, handed back at init as when the desk loads an
   * unloaded surface again (ctx.surface.restored, ADR 0070).
   */
  restored?: unknown;
  /**
   * Bridge methods answered your way, ahead of the stub's copy of the core (cmd.*, perm.*,
   * settings.*, log.*, events.*, ui.surface.*, and the fs.* calls with `files`); they check no
   * grants. Any other method is `unsupported`.
   */
  handlers?: StubHandlers;
  /**
   * Commands the desk provides in the registry (cmd.*), which the app may run with
   * ctx.commands.run; ids nobody registered are unknown_command, as in the core.
   */
  commands?: Record<string, (args: unknown) => unknown>;
  /** This app's manifest commands, prepared by the host before the app mounts. */
  manifestCommands?: CommandContribution[];
  /** Settings at start: a bare key is the app's own, `owner/key` another caller's. */
  settings?: Record<string, unknown>;
  /** The app's grants at start. */
  grants?: Permission[];
  /** Other callers' grants at start: a prompter holding perm:manage, owners to list, ... */
  callers?: Record<string, Permission[]>;
  /** The person's answer to perm.request when no caller holds perm:manage; granted by default. */
  prompt?: (data: PermPromptData) => boolean;
  /** The core's clock, for log entries and grants. */
  now?: () => string;
  /** Methods that fail with the given code whoever serves them. */
  refuse?: Partial<Record<BridgeMethod, ErrorCode>>;
  /**
   * Files by bridge path ("~/Movies/clip.mp4"), text or bytes: with them fs.read (ranges too),
   * fs.url, fs.write, fs.history and fs.restore answer as the core does, under the app's grants;
   * fs.url gives a `data:` URL, and a write keeps what it replaces as a version (ADR 0076).
   */
  files?: StubFiles;
  /**
   * A scripted database server: with it db.open signs in and db.* answer from its statements as the
   * core does (ADR 0281), under the app's db:connect grants; without it db.open is io_error.
   */
  db?: StubDatabase;
  /** The desk's language at start (desk.language, ADR 0250); English by default. */
  language?: Language;
  /** The app's catalogs, as its manifest's `messages` folder holds them: one per language. */
  messages?: { folder: string; catalogs: Partial<Record<Language, MessageCatalog>> };
}

export interface TestHost {
  /** Pass this to `defineUiApp(app, host.transport)`. */
  readonly transport: Transport;
  /** Every bridge request the app made, in order. */
  readonly calls: readonly BridgeRequest[];
  /** How many postMessage batches carried those calls. */
  readonly batches: number;
  /** The last state the app saved. */
  readonly state: unknown;
  /** Whether the app closed its surface. */
  readonly closed: boolean;
  /** Whether the app's surface is shown, after its last show() or hide(); undefined before. */
  readonly visible: boolean | undefined;
  /** Every command the app ran (cmd.invoke), in order. */
  readonly ran: ReadonlyArray<{ name: string; args: unknown }>;
  /** Every key the app passed on to the desk. */
  readonly keys: readonly KeyPress[];
  /** How the app's start went: `desk:ready`, or `desk:failed` with why (ADR 0061). */
  readonly started: { ok: true } | { ok: false; message: string } | undefined;
  /** Every setting: the app's own by key, other callers' as `owner/key`. */
  readonly settings: Record<string, unknown>;
  /** The app's grants, oldest first. */
  readonly grants: readonly Grant[];
  /** Every log entry, whoever wrote it, oldest first. */
  readonly logged: readonly LogEntry[];
  /** The surfaces the app has open (ui.surface.open). */
  readonly surfaces: readonly StubSurface[];
  /** Drag and drop as the runtime brokers it: the app's drags, and drops offered to it. */
  readonly dnd: TestDnd;
  /** Call the bridge as the desk, or as `caller`: how a test makes other callers act. */
  call<M extends BridgeMethod>(
    method: M,
    params: ParamsOf<M>,
    caller?: string,
  ): Promise<ResultOf<M>>;
  /** Deliver a bridge event to the app, whoever it is for. */
  emit(event: BridgeEvent): void;
  /** Send the app a request by name (desk.files.visit, say) and resolve with its answer. */
  command(name: string, args?: unknown): Promise<unknown>;
  /** Ask for the state to keep, as the desk does before it unloads the surface (ui.surface.state). */
  surfaceState(surface?: string): Promise<UiSurfaceStateResult>;
  /** Invoke a command the app registered, as the desk would, and resolve with its answer. */
  invoke(id: string, args?: Record<string, unknown>): Promise<unknown>;
  /** `invoke`, resolving with the whole answer the app sent: its result, focus and gist (ADR 0760). */
  answered(id: string, args?: Record<string, unknown>): Promise<CmdAnswerParams>;
  /** Hand the app a theme, as the runtime does at start and on every change. */
  theme(theme: ThemeState): void;
  /** Change the desk's language, as desk.language does: the app hears desk:language. */
  language(language: Language): void;
  /** Put an item in the stub's index, or replace it, as a sync would: subscribers hear data.changed. */
  upsert(item: Item): void;
  /** Take an item out of the index (false when it was not there); subscribers hear data.changed. */
  remove(source: ItemSource, id: string): boolean;
  /** Wait until every call the app made has been answered. */
  settle(): Promise<void>;
}

export function createTestHost(options: TestHostOptions): TestHost {
  const me = options.appId;
  const answers = new Map<string, (data: CmdAnsweredData) => void>();
  const settings = Object.entries(options.settings ?? {}).map(([name, value]) => {
    const [owner, key] = name.includes("/") ? name.split("/", 2) : [me, name];
    return { owner: owner ?? me, key: key ?? name, value };
  });
  const grants = { ...options.callers, [me]: options.grants ?? [] };
  // Route the core's events as the runtime does: to the apps the core names, and the desk's own.
  const registry = stubCommands(
    (event: BridgeEvent) => {
      if (registry.audience(event).includes(me)) toApp({ type: "desk:event", event });
      if (event.event === "cmd.invoked" && registry.providerOf(event.data.id) === "desk")
        void answerForDesk(event.data);
      else if (event.event === "cmd.answered" && event.data.caller === "desk")
        answers.get(event.data.invocationId)?.(event.data);
    },
    {
      grants,
      settings,
      prompt: options.prompt,
      now: options.now,
      files: options.files,
      db: options.db,
    },
  );
  const refused = Object.fromEntries(
    Object.entries(options.refuse ?? {}).map(([method, code]) => [
      method,
      (params: { scope?: Permission }) => {
        const scope = code === "permission_denied" ? params.scope : undefined;
        throw new StubError(code, `${method} is refused by the test`, scope);
      },
    ]),
  ) as StubHandlers;
  const stub = browserStub({ ...registry.handlers, ...options.handlers, ...refused });
  const bridge = new BridgeClient(stub);
  for (const id of Object.keys(options.commands ?? {})) {
    void registry.handlers["cmd.register"]({ id, title: id }, undefined);
  }
  for (const {
    id,
    title,
    args,
    agent,
    readOnly,
    description,
    result,
    runs,
    keywords,
  } of options.manifestCommands ?? []) {
    if (!id.startsWith(`${me}.`) || runs) continue;
    void registry.handlers["cmd.register"](
      {
        id,
        title,
        argsSchema: args,
        resultSchema: result,
        agent,
        readOnly,
        description,
        keywords,
      },
      me,
    );
  }
  const answerForDesk = async (data: { invocationId: string; id: string; args?: unknown }) => {
    const { invocationId } = data;
    try {
      const result = await options.commands?.[data.id]?.(data.args ?? {});
      await bridge.call("cmd.answer", {
        invocationId,
        ...(result === undefined ? {} : { result }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await bridge.call("cmd.answer", { invocationId, error: { code: "failed", message } });
    }
  };
  const calls: BridgeRequest[] = [];
  const inFlight = new Set<Promise<void>>();
  let handler: ((message: HostMessage) => void) | undefined;
  let state = options.state;
  let batches = 0;
  let closed = false;
  let visible: boolean | undefined;
  let nextCall = 1;
  const keys: KeyPress[] = [];
  let started: TestHost["started"];
  const replies = new Map<number, { resolve(v: unknown): void; reject(e: unknown): void }>();

  const toApp = (message: HostMessage) => queueMicrotask(() => handler?.(message));
  const dnd = testDnd(me, toApp);

  const transport: Transport = {
    ...dnd.transport,
    // The app's own files, as its frame fetches them: only its catalogs are there.
    catalog: async (appId, path) => {
      const { folder, catalogs } = options.messages ?? { folder: "", catalogs: {} };
      if (appId !== me || !folder) return undefined;
      const language = path.slice(folder.length + 1).replace(/\.json$/, "") as Language;
      return path.startsWith(`${folder}/`) ? catalogs[language] : undefined;
    },
    send: (message: AppMessage) => {
      if (dnd.send(message)) return;
      if (message.type === "desk:hello") {
        const { restored, instance, language, messages } = options;
        toApp({
          type: "desk:init",
          appId: options.appId,
          state,
          ...(instance === undefined ? {} : { instance }),
          ...(restored === undefined ? {} : { restored }),
          ...(language === undefined ? {} : { language }),
          ...(messages === undefined ? {} : { messages: messages.folder }),
        });
      } else if (message.type === "desk:state") {
        state = message.state;
      } else if (message.type === "desk:close") {
        closed = true;
      } else if (message.type === "desk:visible") {
        visible = message.visible;
      } else if (message.type === "desk:key") {
        keys.push(message.key);
      } else if (message.type === "desk:reply") {
        const reply = replies.get(message.call);
        replies.delete(message.call);
        if (message.ok) reply?.resolve(message.result);
        else reply?.reject(new Error(`${message.error?.code}: ${message.error?.message}`));
      } else if (message.type === "desk:ready") {
        started ??= { ok: true };
      } else if (message.type === "desk:failed") {
        started ??= { ok: false, message: message.message };
      } else if (message.type === "desk:calls") {
        batches++;
        calls.push(...message.calls);
        const work = Promise.all(
          message.calls.map(async (request) => ({
            id: request.id,
            response: unnamedView(me, request) ?? (await bridge.forward(request, options.appId)),
          })),
        ).then((results) => toApp({ type: "desk:results", results }));
        inFlight.add(work);
        void work.finally(() => inFlight.delete(work));
      }
    },
    listen: (h) => {
      handler = h;
      return () => {
        handler = undefined;
      };
    },
  };

  const command = (name: string, args?: unknown) =>
    new Promise<unknown>((resolve, reject) => {
      const call = nextCall++;
      replies.set(call, { resolve, reject });
      toApp({ type: "desk:command", name, args, call });
    });

  const invoked: TestHost["invoke"] = async (id, args) => {
    const { invocationId } = await bridge.call("cmd.invoke", {
      id,
      ...(args ? { args } : {}),
      scope: { permission: "cmd:invoke", ids: [id] },
    });
    const data = await new Promise<CmdAnsweredData>((resolve) =>
      answers.set(invocationId, resolve),
    );
    answers.delete(invocationId);
    if (data.ok) return data.result;
    throw new Error(`${data.error?.code}: ${data.error?.message}`);
  };

  return {
    transport,
    calls,
    get batches() {
      return batches;
    },
    get started() {
      return started;
    },
    get closed() {
      return closed;
    },
    get visible() {
      return visible;
    },
    get ran() {
      return calls.flatMap((request) =>
        request.method === "cmd.invoke"
          ? [{ name: request.params.id, args: request.params.args }]
          : [],
      );
    },
    keys,
    command,
    surfaceState: (surface = "main") =>
      command("ui.surface.state", { surface }) as Promise<UiSurfaceStateResult>,
    invoke: (id, args) => invoked(id, args),
    answered: async (id, args) => {
      const before = calls.length;
      await invoked(id, args);
      const answer = calls
        .slice(before)
        .find(
          (request): request is Extract<BridgeRequest, { method: "cmd.answer" }> =>
            request.method === "cmd.answer",
        );
      if (!answer) throw new Error(`${id} was answered by nothing`);
      return answer.params;
    },
    theme: (theme) => toApp({ type: "desk:theme", theme }),
    language: (language) => toApp({ type: "desk:language", language }),
    get state() {
      return state;
    },
    get settings() {
      const all = registry.state().settings;
      return Object.fromEntries(
        all.map((s) => [s.owner === me ? s.key : `${s.owner}/${s.key}`, s.value]),
      );
    },
    get grants() {
      return registry.state().grants.flatMap((g) => (g.caller === me ? [g.grant] : []));
    },
    get logged() {
      return registry.state().log;
    },
    get surfaces() {
      return registry.state().surfaces.filter((s) => s.caller === me);
    },
    dnd: dnd.api,
    call: (method, params, caller) => bridge.call(method, params, caller ? { caller } : {}),
    emit: (event) => handler?.({ type: "desk:event", event }),
    upsert: (item) => registry.upsert(item),
    remove: (source, id) => registry.remove(source, id),
    settle: async () => {
      while (inFlight.size > 0) await Promise.all(inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
  };
}
