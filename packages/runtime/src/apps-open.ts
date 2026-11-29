/**
 * desk.apps.open (ADR 0109): bring an app up and give it the focus. A UI app launches its
 * frame (apps.ts). A data-only app, a view or a policy, has no frame: it opens what its own
 * `<id>.open` command shows (desk.today's day, desk.fleet's board). That command is an alias
 * (policies/aliases.ts), run here by its target, since an app just turned on has no alias yet. An
 * app with neither has nothing to show, and the answer says so. With `another: true` an app
 * whose first surface says `instances: "many"` opens in a further window, a page of its own (ADR
 * 0212's windows, ADR 0226), and the answer names it; its first window opens as always.
 */
import type { AppInfo, BridgeClient, CommandCall } from "@endue-ai/bridge";
import { OPEN_APP } from "./agent-specs";
import { CommandError, type Commands } from "./commands";

const MANAGE = { permission: "app:manage" } as const;
const ERIS = "agent:eris";
const OPEN = "desk.apps.open";

async function requestOpenScope(bridge: BridgeClient, app: string): Promise<void> {
  const { granted } = await bridge.call(
    "perm.request",
    {
      permission: { permission: "cmd:invoke", ids: [OPEN] },
      duration: "session",
      reason: `Opening ${app} needs permission to enable it or run its opener`,
    },
    { caller: ERIS },
  );
  if (!granted) throw new CommandError("cancelled", "Eris was refused the app opening scope");
}

/** What opens a data-only app: its own `<id>.open` command's target. */
export function openerOf(info: AppInfo): CommandCall | undefined {
  return info.manifest?.contributes?.commands?.find((c) => c.id === `${info.id}.open`)?.runs;
}

export interface OpenAppDeps {
  commands: Commands;
  bridge: BridgeClient;
  /** Launch a UI app (AppHost.launch); it says when there is no such app. */
  launch(id: string, waitForReady: boolean, beforeEnable?: () => Promise<void>): Promise<void>;
  focus(id: string): void;
  /** Another window of a running app (AppHost.another): its key; undefined: none runs. */
  another?(id: string, waitForReady: boolean): Promise<string | undefined>;
}

/** `OpenAppDeps.another` over an app host: a running app's next window, once asked for. */
export function anotherWindow(host: {
  instances(app: string): string[];
  another(app: string): string;
  whenReady(key: string): Promise<void>;
}): NonNullable<OpenAppDeps["another"]> {
  return async (id, waitForReady) => {
    if (host.instances(id).length === 0) return undefined;
    const key = host.another(id);
    if (waitForReady) await host.whenReady(key);
    return key;
  };
}

export function defineOpenApp(deps: OpenAppDeps): () => void {
  const { commands, bridge, launch, focus } = deps;
  return commands.define(OPEN, {
    title: "Open an app",
    owner: "desk",
    keywords: ["launch", "application"],
    run: async (args, { caller }) => {
      const {
        app: id,
        waitForReady,
        another,
      } = (args ?? {}) as {
        app?: unknown;
        waitForReady?: unknown;
        another?: unknown;
      };
      if (typeof id !== "string") throw new Error("Choose an app to open");
      const askScope = caller === ERIS ? () => requestOpenScope(bridge, id) : undefined;
      const { apps } = await bridge.call("app.list", { scope: MANAGE });
      const info = apps.find((p) => p.id === id);
      if (another === true) {
        if (info?.manifest?.surfaces?.[0]?.instances !== "many")
          throw new CommandError(
            "failed",
            `${id} opens in one window: its manifest's first surface does not say instances: "many"`,
          );
        if (!info.enabled) await askScope?.();
        const window = await deps.another?.(id, waitForReady === true);
        if (window !== undefined) {
          focus(window);
          return { window };
        }
      }
      if (info?.status !== "ready" || !info.manifest || info.manifest.kind === "ui") {
        await launch(id, waitForReady === true, askScope);
        focus(id);
        return;
      }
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
      if (!info.enabled)
        await bridge.call("app.setEnabled", { app: id, enabled: true, scope: MANAGE });
      await commands.run(opens.command, opens.args ?? {});
    },
    // Eris brings an app up before working in it, or when the person asks (ADR 0109).
    agent: OPEN_APP,
  });
}
