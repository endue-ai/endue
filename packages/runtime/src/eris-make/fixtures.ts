// A desk faked for the tests of Eris's app tools (ADR 0807): the commands she defines, the
// notices, her store, and a core answering app.list, app.save, app.source and app.remove that raises
// versions and keeps the earlier ones as the real one does (#1935). Each page the desk opens may
// report what went wrong in it (#1937): `opened` says what the page of an app reports once its
// window opened, and `report` delivers one at any time. `answer` takes the core's other methods
// first (a build's, ADR 0952), `emit` delivers a local agent run's step, and `press` runs a command
// as the person does, from a card.
import type { PageCheck } from "../apps-checks";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { mountErisMake } from "./commands";

type Run = (args?: unknown, from?: unknown) => unknown;
export type File = { path: string; text: string };
type Kept = { manifest: Record<string, unknown>; files: File[] };
export type App = {
  id: string;
  temporary?: boolean;
  manifest?: Record<string, unknown>;
  files?: File[];
  versions?: Kept[];
};

export interface DeskOptions {
  /** What each app's page reports once its window opened; nothing when undefined. */
  opened?: (id: string) => PageCheck | undefined;
  /** False when no window opens. */
  opens?: boolean;
  /** How long the tools wait for a page's report. */
  checkMs?: number;
  /** Answers the core's other methods; undefined passes the call on. */
  answer?: (method: string, params: Record<string, unknown>) => Promise<unknown> | undefined;
  /** What the runtime's store holds at the start. */
  store?: Record<string, unknown>;
  /** How often a build is looked at again. */
  buildPollMs?: number;
}

/** The next patch, as the core raises a saved app's version. */
const next = (version: unknown) => {
  const [major, minor, patch] = String(version).split(".").map(Number);
  return `${major}.${minor}.${(patch ?? 0) + 1}`;
};
const notFound = (why: string) =>
  Promise.reject(Object.assign(new Error(why), { code: "not_found" }));

export function desk(held: App[] = [], options: DeskOptions = {}) {
  const commands = new Map<string, Run>();
  const ran: Array<[string, unknown]> = [];
  const calls: Array<[string, Record<string, unknown>]> = [];
  const notices: Array<Record<string, unknown>> = [];
  const store: Record<string, unknown> = { ...options.store };
  const runListeners = new Set<(event: unknown) => void>();
  const emit = (event: unknown) => {
    for (const listener of [...runListeners]) listener(event);
  };
  const installed = new Map(held.map((a) => [a.id, a]));
  const listeners = new Set<(app: string, check: PageCheck) => void>();
  const clock = { now: Date.parse("2026-12-18T10:00:00Z") };
  const report = (app: string, check: PageCheck) => {
    for (const listener of [...listeners]) listener(app, check);
  };
  const ctx = {
    store: new Store(emptyState("en")),
    wall: () => clock.now,
    bridge: {
      localAgents: {
        onEvent: (listener: (event: unknown) => void) => {
          runListeners.add(listener);
          return () => runListeners.delete(listener);
        },
      },
    },
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: (id: string, args?: unknown) => {
          ran.push([id, args]);
          if (id === "desk.apps.open" && options.opens === false)
            return Promise.reject(new Error("no window"));
          const app = (args as { app?: string } | undefined)?.app;
          const check = id === "desk.apps.open" && app ? options.opened?.(app) : undefined;
          if (app && check) setTimeout(() => report(app, check), 0);
          return Promise.resolve();
        },
      },
      apps: {
        onCheck: (listener: (app: string, check: PageCheck) => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      notify: (notice: Record<string, unknown>) => notices.push(notice),
      // The theme in force, as the trial's picture takes it (ADR 0958).
      theme: () => ({
        scheme: "dark",
        contrast: "normal",
        reducedMotion: false,
        variables: { "--desk-bg": "#101010" },
        fonts: [],
        themes: [],
        tokens: {},
        fixes: [],
      }),
    },
  } as unknown as ShellCtx;
  const core = {
    call: (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      const answered = options.answer?.(method, params);
      if (answered) return answered;
      if (method === "app.list") return Promise.resolve({ apps: [...installed.values()] });
      if (method === "store.get") return Promise.resolve({ value: store[String(params.key)] });
      if (method === "store.set") {
        store[String(params.key)] = params.value;
        return Promise.resolve({});
      }
      if (method === "app.save") {
        const manifest = { ...(params.manifest as { id: string; version: string }) };
        const before = installed.get(manifest.id);
        const given = params.files as File[] | undefined;
        const versions = before?.versions ?? [];
        if (before?.manifest && before.files && given) {
          versions.unshift({ manifest: before.manifest, files: before.files });
          versions.splice(10);
          manifest.version = next(before.manifest.version);
        }
        const app: App = {
          id: manifest.id,
          manifest,
          files: given ?? before?.files,
          temporary: params.temporary === true || undefined,
          versions,
        };
        installed.set(manifest.id, app);
        return Promise.resolve({ app: { ...app, folder: `/data/apps/${manifest.id}` } });
      }
      if (method === "app.source") {
        const held = installed.get(String(params.app));
        if (!held?.manifest || !held.files) return notFound(`no app ${params.app}`);
        const asked = params.version ?? held.manifest.version;
        const at =
          asked === held.manifest.version
            ? { manifest: held.manifest, files: held.files }
            : held.versions?.find((v) => v.manifest.version === asked);
        if (!at) return notFound(`${params.app} keeps no version ${asked}`);
        return Promise.resolve({
          app: held.id,
          version: at.manifest.version,
          manifest: at.manifest,
          files: at.files,
          versions: (held.versions ?? []).map((v) => v.manifest.version),
        });
      }
      if (method === "app.remove") {
        installed.delete(String(params.app));
        return Promise.resolve({});
      }
      return Promise.reject(new Error(`unexpected ${method}`));
    },
  };
  const unmount = mountErisMake(ctx, core as never, {
    checkMs: options.checkMs ?? 20,
    buildPollMs: options.buildPollMs ?? 60_000,
  });
  const run = (id: string, args?: unknown) =>
    Promise.resolve(commands.get(id)?.(args, { caller: "agent:eris" }));
  const press = (id: string, args?: unknown, from?: unknown) =>
    Promise.resolve().then(() => commands.get(id)?.(args, from));
  const saves = () =>
    calls.filter(([m]) => m === "app.save").map(([, p]) => p) as Array<Record<string, unknown>>;
  return {
    run,
    press,
    emit,
    unmount,
    ctx,
    ran,
    calls,
    notices,
    store,
    installed,
    saves,
    report,
    clock,
    listeners,
  };
}
