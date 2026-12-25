/**
 * desk.apps.open (ADR 0109): bring an app up and give it the focus. A UI app launches its
 * frame (apps.ts); one whose every surface starts hidden (an overlay's board, ADR 0542) shows
 * itself by its own `<id>.open` command once it is ready. A data-only app, a view or a policy,
 * has no frame: it opens what its own `<id>.open` command shows (desk.today's day). That command is
 * an alias (policies/aliases.ts), run here by its target, since an app just turned on has no alias
 * yet. An app with neither has nothing to show. Every windowed app can open a fresh window
 * (ADR 0441). An app the desk does not hold is not installed (ADR 0828).
 */
import type { AppInfo, BridgeClient, CommandCall } from "@endue-ai/bridge";
import { OPEN_APP } from "./agent-specs";
import { notInstalled } from "./apps-absent";
import { hasSurface } from "./apps-launch";
import { CommandError, type Commands } from "./commands";
import { type PolicyWords, policyWords } from "./policies/words";
import { aliasAllowed } from "./policy";

const MANAGE = { permission: "app:manage" } as const;
const ERIS = "agent:eris";
const OPEN = "desk.apps.open";

async function requestOpenScope(
  bridge: BridgeClient,
  app: string,
  say: PolicyWords,
): Promise<void> {
  const { granted } = await bridge.call(
    "perm.request",
    {
      permission: { permission: "cmd:invoke", ids: [OPEN] },
      duration: "session",
      reason: say("appsOpenReason", { app }),
    },
    { caller: ERIS },
  );
  if (!granted) throw new CommandError("cancelled", "Eris was refused the app opening scope");
}

/**
 * What opens a data-only app: its own `<id>.open` command's target, when its alias may name it
 * (`aliasAllowed`): the desk runs it on its own word, for the person or for Eris (ADR 0936).
 */
export function openerOf(info: AppInfo): CommandCall | undefined {
  const runs = info.manifest?.contributes?.commands?.find((c) => c.id === `${info.id}.open`)?.runs;
  return runs && aliasAllowed(info.id, info.builtIn, runs) ? runs : undefined;
}

/** The `<id>.open` a UI app answers itself, when every surface of it starts hidden. */
export function shownByOpen(info: AppInfo | undefined): string | undefined {
  const manifest = info?.manifest;
  const surfaces = manifest?.surfaces ?? [];
  if (manifest?.kind !== "ui" || surfaces.length === 0 || !surfaces.every((s) => s.hidden))
    return undefined;
  const id = `${info?.id}.open`;
  return manifest.contributes?.commands?.some((c) => c.id === id && !c.runs) ? id : undefined;
}

export interface OpenAppDeps {
  commands: Commands;
  bridge: BridgeClient;
  /** Launch a UI app (AppHost.launch); it says when the app cannot launch. */
  launch(id: string, waitForReady: boolean, beforeEnable?: () => Promise<void>): Promise<void>;
  focus(id: string): unknown;
  /** Whether the desk places this app's surface in a window. */
  windowed(info: AppInfo): boolean;
  openWindow(
    id: string,
    waitForReady: boolean,
    beforeEnable?: () => Promise<void>,
  ): Promise<string | undefined>;
  /** The desk's words: the command's name and why Eris asks to open an app. */
  say?: PolicyWords;
}

/** Open an independent window. The first launch keeps its existing undefined result. */
export function anotherWindow(
  host: {
    instances(app: string): string[];
    another(app: string): string;
    launch: OpenAppDeps["launch"];
    whenReady(key: string): Promise<void>;
  },
  focus: OpenAppDeps["focus"],
  /** An app that started asleep has no window yet: its first opens, not another. */
  hasWindow = (id: string) => host.instances(id).length > 0,
): OpenAppDeps["openWindow"] {
  const starting = new Map<string, Promise<void>>();
  return async (id, waitForReady, beforeEnable) => {
    const pending = starting.get(id);
    if (pending) await pending;
    let key: string | undefined;
    if (hasWindow(id)) {
      key = host.another(id);
    } else {
      // Concurrent requests must let the first one mount the app before minting more windows.
      const launch = host.launch(id, false, beforeEnable);
      starting.set(id, launch);
      try {
        await launch;
      } finally {
        starting.delete(id);
      }
    }
    // A window outside the live set can only greet the host after it comes into view.
    await focus(key ?? id);
    if (waitForReady) await host.whenReady(key ?? id);
    return key;
  };
}

type AskScope = (() => Promise<void>) | undefined;

/** Fresh windows of a windowed app (ADR 0441): one, or `count`, and how many opened if one fails. */
async function openWindows(
  deps: OpenAppDeps,
  info: AppInfo,
  count: number | undefined,
  waitForReady: boolean,
  askScope: AskScope,
) {
  const id = info.id;
  if (!hasSurface(info, true) || !deps.windowed(info))
    throw new CommandError("failed", `${id} has no app window to open independently`);
  if (!info.enabled) await askScope?.();
  const openOne = () => deps.openWindow(id, waitForReady, askScope);
  if (count === undefined) {
    const window = await openOne();
    return window === undefined ? undefined : { window };
  }
  const windows: string[] = [];
  try {
    while (windows.length < count) windows.push((await openOne()) ?? id);
  } catch (error) {
    if (windows.length === 0) throw error;
    throw new CommandError(
      error instanceof CommandError ? error.code : "failed",
      `Opened ${windows.length} of ${count} windows of ${id}. ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return { windows };
}

/** A data-only app: what its own `<id>.open` names, turned on first if it is off. */
async function openData(deps: OpenAppDeps, info: AppInfo, askScope: AskScope): Promise<void> {
  const { commands, bridge } = deps;
  const id = info.id;
  const opens = openerOf(info);
  if (!opens) throw new Error(`${id} has no window to open`);
  // Match the built-in data openers the core treats as safe (ADR 0369).
  const target = commands.list().find((command) => command.id === opens.command);
  const trusted =
    info.builtIn &&
    target?.irreversible !== true &&
    ((opens.command === "desk.views.open" && target?.provider === "desk.views") ||
      (opens.command === "desk.universal.open" && target?.provider === "desk.universal"));
  if (!info.enabled || !trusted) await askScope?.();
  if (!info.enabled) await bridge.call("app.setEnabled", { app: id, enabled: true, scope: MANAGE });
  await commands.run(opens.command, opens.args ?? {});
}

export function defineOpenApp(deps: OpenAppDeps): () => void {
  const { commands, bridge, launch, focus, say = policyWords() } = deps;
  return commands.define(OPEN, {
    title: () => say("appsOpenCommand"),
    owner: "desk",
    keywords: ["launch", "application"],
    run: async (args, { caller }) => {
      const {
        app: id,
        waitForReady,
        another,
        count,
      } = (args ?? {}) as {
        app?: unknown;
        waitForReady?: unknown;
        another?: unknown;
        count?: unknown;
      };
      if (typeof id !== "string") throw new Error("Choose an app to open");
      if (
        count !== undefined &&
        (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1)
      )
        throw new CommandError("failed", "Window count must be a positive integer");
      const askScope = caller === ERIS ? () => requestOpenScope(bridge, id, say) : undefined;
      const { apps } = await bridge.call("app.list", { scope: MANAGE });
      const info = apps.find((p) => p.id === id);
      // Nothing to launch, turn on or ask a scope for.
      if (!info) throw notInstalled(id);
      if (another === true || count !== undefined)
        return openWindows(deps, info, count, waitForReady === true, askScope);
      if (info.status === "ready" && info.manifest && !hasSurface(info, true))
        return openData(deps, info, askScope);
      const shows = shownByOpen(info);
      await launch(id, waitForReady === true || shows !== undefined, askScope);
      if (shows) await commands.run(shows, {});
      else focus(id);
    },
    // Eris brings an app up before working in it, or when the person asks (ADR 0109).
    agent: OPEN_APP,
  });
}
