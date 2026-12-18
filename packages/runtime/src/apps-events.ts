/**
 * Which app windows hear a core event (`AppHost`). Owned events (a turn, a watch, a
 * subscription, a process) go to the window whose call started them; a command invocation to the
 * provider's window in use and a command's answer to the window that ran it; an event the core
 * addressed to apps to every window of each; connector, view, permission and app changes to
 * every window of the apps that manage them. An app with one window has one key, its id
 * (ADR 0212).
 */
import type {
  AppChangedData,
  AppInfo,
  BridgeClient,
  BridgeEvent,
  BridgeRequest,
  BridgeResponse,
  Permission,
} from "@endue-ai/bridge";
import type { AppCommands } from "./app-commands";
import { recipientsOf } from "./app-messages";
import { named } from "./app-origins";
import { closeLate } from "./apps-db";
import type { WindowSearch } from "./apps-search";
import { type AppInstances, appOf } from "./instances";
import { eventKey, type Owners } from "./owners";

export interface EventRoutes {
  owners: Owners;
  commands: AppCommands;
  instances: AppInstances;
  mounted: ReadonlyMap<string, AppInfo>;
  /** Post a message to one window. */
  post(key: string, message: unknown): void;
  /** Closes the database sessions of a window that is gone (`apps-db.ts`). */
  bridge: BridgeClient;
  /** An app list with each app's titles in the desk's language, as the host keeps its own. */
  titled?(apps: AppInfo[]): Promise<AppInfo[]>;
}

const IMAGES = "endue.images";
const IMAGE_COMMANDS = new Set(
  ["details", "zoom", "turn", "step", "compare", "pan", "show-details", "slice"].map(
    (name) => `${IMAGES}.${name}`,
  ),
);

/** Route a core event to the windows it is for. False for app.changed, which the host acts on. */
export function routeEvent(event: BridgeEvent, routes: EventRoutes): boolean {
  const { owners, commands, instances, mounted } = routes;
  const deliver = (key: string | undefined) => {
    if (key !== undefined) routes.post(key, { type: "desk:event", event });
  };
  const key = eventKey(event);
  if (key !== undefined) {
    // Owned events go only to the window whose call started them; other apps never see them.
    const owner = owners.route(event, key);
    if (owner !== undefined && instances.has(owner)) deliver(owner);
    return true;
  }
  if (event.event === "connector.changed" || event.event === "view.changed") {
    broadcast(
      event,
      routes,
      event.event === "connector.changed" ? "connector:manage" : "view:manage",
    );
    return true;
  }
  if (event.event === "cmd.invoked" || event.event === "cmd.answered") {
    // The provider hears its invocations; a caller hears its answers. The desk's own go nowhere.
    const target =
      event.event === "cmd.invoked" && IMAGE_COMMANDS.has(event.data.id)
        ? (event.data.args as { window?: unknown } | undefined)?.window
        : undefined;
    const app = commands.route(event, mounted, target === undefined);
    if (app === undefined) return true;
    if (target !== undefined && app === IMAGES && mounted.get(app)?.builtIn) {
      // A pane's view in desk.windows.list names the app instance, even in a tabbed window.
      const pane =
        typeof target === "string" && target.startsWith("app:") ? target.slice("app:".length) : "";
      if (appOf(pane) === app && instances.has(pane)) deliver(pane);
      else commands.refuse({ event }, app, "The requested Images pane is not open");
      return true;
    }
    deliver(
      event.event === "cmd.answered"
        ? instances.answered(event.data.invocationId, app)
        : instances.inUse(app),
    );
    return true;
  }
  if (event.event === "app.changed") return false;
  // An event the core addressed (a prompt to the perm:manage holder, a subscribed event) goes to
  // the apps it names; one that names nobody goes to whoever manages what it is about.
  const to = recipientsOf(event);
  if (to) {
    for (const id of to) for (const window of instances.of(id)) deliver(window);
  } else if (event.event === "perm.prompt" || event.event === "perm.changed") {
    broadcast(event, routes, "perm:manage");
  }
  return true;
}

/** An event for every window of the apps that manage what it is about (app:manage by default). */
export function broadcast(
  event: BridgeEvent,
  routes: EventRoutes,
  manage: Permission["permission"] = "app:manage",
): void {
  for (const [id, info] of routes.mounted) {
    const manages = info.manifest?.permissions?.some((p) => p.permission === manage);
    if (!manages) continue;
    for (const key of routes.instances.of(id)) routes.post(key, { type: "desk:event", event });
  }
}

/**
 * A call's answer names the turn, watch, subscription, process or command run it started: its
 * events go to the window that made the call, those that came early first. An unsubscribe ends
 * its key.
 */
export function claim(
  request: BridgeRequest,
  response: BridgeResponse,
  owner: string,
  routes: EventRoutes,
): void {
  routes.commands.observe(request, response, appOf(owner));
  if (request.method === "cmd.invoke" && response.ok)
    routes.instances.ran((response.result as { invocationId: string }).invocationId, owner);
  if (request.method === "data.unsubscribe" && response.ok) {
    routes.owners.release(`sub:${request.params.subscriptionId}`);
    return;
  }
  for (const event of routes.owners.claim(request, response, owner)) {
    routes.post(owner, { type: "desk:event", event });
  }
  // The window closed while its call ran: a database session it opened has nobody to use it.
  if (!routes.instances.has(owner))
    closeLate(request, response, owner, routes.owners, routes.bridge);
}

/**
 * An app's own app.list in the desk's language (the launcher's): the core answers with the
 * manifests' English titles, and a window titled 터미널 was listed as Terminal (issue 1692).
 */
async function titledList(
  request: BridgeRequest,
  response: BridgeResponse,
  routes: Pick<EventRoutes, "titled">,
): Promise<BridgeResponse> {
  if (request.method !== "app.list" || !response.ok || !routes.titled) return response;
  const { apps } = response.result as { apps: AppInfo[] };
  return {
    ...response,
    result: { ...(response.result as object), apps: await routes.titled(apps) },
  };
}

/**
 * Forward the calls one app window sent together. Each is answered as it settles, so a slow one
 * holds up no other, and the events of what it started follow its answer.
 */
export async function forwardCalls(
  id: string,
  calls: BridgeRequest[],
  routes: EventRoutes,
  search: WindowSearch,
): Promise<void> {
  routes.instances.touch(id);
  await Promise.all(
    calls.map(async (request) => {
      routes.owners.started(request);
      try {
        const sent = search.call(id, named(id, request, routes.mounted));
        const response = await titledList(request, await routes.bridge.forward(...sent), routes);
        routes.post(id, { type: "desk:results", results: [{ id: request.id, response }] });
        claim(request, response, id, routes);
      } finally {
        routes.owners.settled(request);
      }
    }),
  );
}

/** What an app's change (app.changed) asks of the host. */
export interface ChangeHost {
  /** The mounted apps; an update keeps the new revision here. */
  mounted: Map<string, AppInfo>;
  /** Whether an app was not ready when last listed. */
  unready(app: string): boolean;
  windows(app: string): string[];
  /** The apps; `wait`: the ms their titles in the desk's language may take. */
  list(wait?: number): Promise<AppInfo[]>;
  mount(info: AppInfo): void;
  unmount(app: string): void;
  dropOwners(key: string): void;
  /** Load window `key`'s page at `info`'s revision, in place. */
  reload(key: string, info: AppInfo): void;
  /** Open the surface of an app that started asleep. */
  rise(app: string): void;
  /** Take every app's manifest and window title from the list again: an update may rename one. */
  retitle?(): void;
}

/** An app was updated, turned on or off, installed or removed: its windows follow. */
export function appChanged(data: AppChangedData, host: ChangeHost): void {
  const { app, change, revision } = data;
  const info = host.mounted.get(app);
  const fresh = (then: (info: AppInfo | undefined) => void) =>
    void host.list().then((all) => then(all.find((p) => p.id === app)));
  switch (change) {
    case "updated":
      // A native app has no entry: its frame loads again, and the desk starts its new program.
      if (info?.manifest?.entry || info?.manifest?.native) {
        const next = { ...info, revision };
        host.mounted.set(app, next);
        for (const key of host.windows(app)) host.reload(key, next);
        // A new version may carry a new name, as a sketch Eris keeps does (ADR 0807).
        host.retitle?.();
      } else if (!info && host.unready(app)) {
        // A dev folder filled or fixed while the desk runs: the app turns ready on its update.
        // One the person or the app put away stays away; mount takes only a ready, enabled UI app.
        fresh((found) => found && host.mount(found));
      }
      break;
    case "disabled":
    case "removed":
      for (const key of host.windows(app)) host.dropOwners(key);
      host.unmount(app);
      break;
    case "enabled":
    case "installed":
      fresh((found) => {
        if (found) host.mount({ ...found, enabled: true });
        // Turned on while it sleeps since the start (desk.display.show does): its surface opens.
        host.rise(app);
      });
      break;
  }
}
