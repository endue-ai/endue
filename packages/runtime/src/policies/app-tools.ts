/** Agent tools for app inventory, market reviews, and narrowing existing permissions. */
import type { AppInfo, BridgeClient, MarketKind } from "@endue-ai/bridge";
import { windowTitle } from "../app-title-messages";
import { MANAGE_APPS } from "../apps-launch";
import { CommandError, type Commands } from "../commands";
import { moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";
import { type DeskContext, disposer, type Installed } from "./context";

const text = moduleText("policies", catalogs);

const PERMISSIONS = { permission: "perm:manage" } as const;
const NAME = { type: "string", minLength: 1 };
const QUERY = { type: "string", maxLength: 500 };
const KINDS = ["view", "pack", "app", "theme", "design-system"] satisfies MarketKind[];
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  additionalProperties: false,
  properties,
  ...(required.length ? { required } : {}),
});
const lower = (value: string | undefined) => value?.trim().toLowerCase() ?? "";

interface AppTools {
  opened(app: string): boolean;
  confirmClose(app: string): Promise<boolean>;
}

export function installAppTools(
  { hub, bridge, language }: Pick<DeskContext, "hub" | "bridge" | "language">,
  { opened, confirmClose }: AppTools,
): Installed {
  const offs = disposer();
  const { commands } = hub;
  const apps = async () => (await bridge.call("app.list", { scope: MANAGE_APPS })).apps;
  // Each app by the name its window carries in the desk's language (its surface's title from its
  // catalog, ADR 0393), so the launcher's tile and the app's window say the same name (ADR 0808).
  offs.add(
    commands.define("desk.apps.names", {
      title: () => text(language?.() ?? "en", "appsNames"),
      owner: "desk",
      run: async () => {
        // The app host's list carries the titles in the desk's language; the core's, as written.
        const titled = new Map(hub.apps.map((info) => [info.id, info]));
        return {
          apps: (await apps()).map((info) => ({
            id: info.id,
            name: windowTitle(titled.get(info.id) ?? info),
          })),
        };
      },
    }),
  );
  const grants = async (caller?: string) => {
    const known = new Set((await apps()).map((app) => app.id));
    const eligible = (id: string) => id.startsWith("agent:") || known.has(id);
    if (caller !== undefined && !eligible(caller)) return [];
    const result = await bridge.call("perm.list", {
      scope: PERMISSIONS,
      ...(caller === undefined ? {} : { caller }),
    });
    return result.grants.filter((held) => eligible(held.caller));
  };

  offs.add(
    commands.define("desk.apps.list", {
      title: "List installed apps",
      owner: "desk",
      agent: {
        description:
          "List the installed apps by name or ID and see whether they are enabled, autoloaded and open.",
        args: schema({ state: { enum: ["on", "off", "open", "failed"] }, query: QUERY }),
        readOnly: true,
      },
      run: async (args) => {
        const { state, query } = args as { state?: string; query?: string };
        const needle = lower(query);
        const shown = (await apps()).filter(
          (app) =>
            stateMatches(app, opened(app.id), state) &&
            [app.id, app.manifest?.name].some((name) => lower(name).includes(needle)),
        );
        return {
          apps: shown.map(({ id, enabled, manifest }) => ({
            id,
            name: manifest?.name ?? id,
            kind: manifest?.kind ?? null,
            enabled,
            autoload: manifest?.autoload === true,
            open: opened(id),
          })),
        };
      },
    }),
  );

  offs.add(
    commands.define("desk.apps.turn-off", {
      title: "Turn off an installed app",
      owner: "desk",
      agent: {
        description: "Turn off an installed app by its exact ID from desk.apps.list.",
        args: schema({ app: NAME }, ["app"]),
      },
      run: async (args, { caller }) => {
        const { app: id } = args as { app: string };
        const before = (await apps()).find((app) => app.id === id);
        if (!before) throw new CommandError("failed", `No installed app ${id}`);
        if (caller?.startsWith("agent:")) {
          if (before.manifest?.permissions?.some(({ permission }) => permission === "perm:manage"))
            throw new CommandError("failed", "Manage the permissions responder in the Apps window");
          if (!(await confirmClose(id)))
            throw new CommandError("cancelled", "Turning off the app was cancelled");
        }
        const { app } = await bridge.call("app.setEnabled", {
          app: id,
          enabled: false,
          scope: MANAGE_APPS,
        });
        return { id, enabled: app.enabled };
      },
    }),
  );

  // These two commands are owned by the desk. The Permissions provider's approval tools stay
  // protected by the core's rule for manifests declaring perm:manage.
  offs.add(
    commands.define("endue.permissions.grants", {
      title: "List app and agent grants",
      owner: "desk",
      agent: {
        description:
          "Read the grants installed apps and agents hold. Optionally give an exact caller ID.",
        args: schema({ caller: NAME }),
        readOnly: true,
      },
      run: async (args) => ({ grants: await grants((args as { caller?: string }).caller) }),
    }),
  );
  offs.add(
    commands.define("endue.permissions.revoke", {
      title: "Revoke an app or agent grant",
      owner: "desk",
      agent: {
        description: "Revoke one grant by its ID from endue.permissions.grants.",
        args: schema({ grant: NAME }, ["grant"]),
      },
      run: async (args, { caller }) => {
        const { grant } = args as { grant: string };
        const held = (await grants()).find((entry) => entry.grant.grantId === grant);
        if (!held)
          throw new CommandError("failed", "Give a grant ID from endue.permissions.grants");
        if (caller?.startsWith("agent:") && held.grant.permission.permission === "perm:manage")
          throw new CommandError("failed", "Manage that grant in the Permissions window");
        await bridge.call("perm.revoke", { grantId: grant, scope: PERMISSIONS });
        return { grant, revoked: true };
      },
    }),
  );
  return { dispose: offs.dispose };
}

function stateMatches(app: AppInfo, open: boolean, state?: string): boolean {
  switch (state) {
    case "on":
      return app.enabled;
    case "off":
      return !app.enabled;
    case "open":
      return open;
    case "failed":
      return app.status === "failed";
    default:
      return true;
  }
}

export interface MarketChoice {
  kind: MarketKind;
  id: string;
}

export function installMarketTools(
  bridge: BridgeClient,
  commands: Commands,
  review: (choice: MarketChoice) => unknown,
): () => void {
  const offs = disposer();
  const kind = { enum: KINDS };
  offs.add(
    commands.define("desk.market.search", {
      title: "Search the market",
      owner: "desk",
      agent: {
        description:
          "Search the current market by kind and text. Give an empty query to list that kind.",
        args: schema({ kind, query: QUERY }, ["kind", "query"]),
        readOnly: true,
      },
      run: async (args) => {
        const { kind: requested, query } = args as { kind: MarketKind; query: string };
        const needle = lower(query);
        const { entries } = await bridge.call("market.list", { scope: MANAGE_APPS });
        return {
          entries: entries
            .filter(
              ({ entry }) =>
                entry.kind === requested &&
                [entry.id, entry.name, entry.description, entry.publisher].some((part) =>
                  lower(part).includes(needle),
                ),
            )
            .slice(0, 50)
            .map(({ entry, state, verified }) => ({
              id: entry.id,
              name: entry.name,
              kind: entry.kind,
              version: entry.version,
              publisher: entry.publisher,
              description: entry.description,
              state,
              verified,
            })),
        };
      },
    }),
  );
  offs.add(
    commands.define("desk.market.install", {
      title: "Install from the market",
      owner: "desk",
      agent: {
        description:
          "Install an exact market ID and kind from desk.market.search after the person reviews its permissions.",
        args: schema({ kind, id: NAME }, ["kind", "id"]),
        irreversible: true,
        risk: "runs",
      },
      run: (args) => review(args as MarketChoice),
    }),
  );
  return offs.dispose;
}
