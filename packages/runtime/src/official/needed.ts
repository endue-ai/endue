/**
 * An app a control needs (ADR 0911): one way across the desk to say what a missing app is and, for an
 * official one, to install it on the person's press. `desk.apps.need { app }` answers whether the
 * desk holds the app and, when it does not, whether the build's catalog lists it and its name in
 * the desk's language. `desk.apps.install-official { app }` installs an official app at once, with
 * the notice and its Undo (ADR 0901), and nothing the catalog does not list. Nothing calls it
 * because a control found an app missing: only a press does, so both answer only the person, the
 * desk's own notices and the desk's own apps (`builtIn`: the installer's and official apps that
 * passed the release check, ADR 0862), and neither is a tool of Eris's.
 */
import type { AppInfo, BridgeClient, Language } from "@endue-ai/bridge";
import { windowTitle } from "../app-title-messages";
import { CommandError, type Commands } from "../commands";
import { moduleText } from "../i18n/messages";
import * as catalogs from "../policies/catalogs";
import { type Asked, installAsked } from "./asked";
import { type OfficialApp, officialApps } from "./catalog";

const text = moduleText("policies", catalogs);

/** What a missing app is. */
export const NEED = "desk.apps.need";
/** Install an official app on the person's press. */
export const INSTALL_OFFICIAL = "desk.apps.install-official";

/** What the desk says of an app a control needs. */
export interface Needed {
  app: string;
  installed: boolean;
  /** Missing, and the build's catalog lists it: one press installs it. */
  official: boolean;
  /** Its name in the desk's language: its window's for an installed app, the catalog's for an official one, else its id. */
  name: string;
}

/** What the desk can say of app `id` without the network. */
export function neededOf(
  id: string,
  listed: readonly AppInfo[],
  language: Language,
  catalog: readonly OfficialApp[] = officialApps,
): Needed {
  const held = listed.find((app) => app.id === id);
  if (held) return { app: id, installed: true, official: false, name: windowTitle(held) };
  const known = catalog.find((app) => app.id === id);
  const name = known ? (known.names[language] ?? known.names.en) : id;
  return { app: id, installed: false, official: known !== undefined, name };
}

/** Whether `caller` may ask: the person, the desk's notices, or one of the desk's own apps. */
export const mayAsk = (caller: string | undefined, listed: readonly AppInfo[]): boolean =>
  caller === undefined ||
  caller === "desk" ||
  listed.some((app) => app.id === caller && app.builtIn === true);

export interface NeededDeps extends Asked {
  /** The apps the desk holds, as last listed. */
  apps: () => readonly AppInfo[];
}

const appOf = (args: unknown) => {
  const app = (args as { app?: unknown } | undefined)?.app;
  if (typeof app !== "string" || !app) throw new CommandError("failed", "Name the app");
  return app;
};

/** Define both commands; what they answer is in this file's head. */
export function defineNeeded(commands: Pick<Commands, "define">, deps: NeededDeps): () => void {
  const catalog = deps.catalog ?? officialApps;
  const allowed = (caller: string | undefined) => {
    if (!mayAsk(caller, deps.apps()))
      throw new CommandError("failed", "This answers only the person and the desk's own apps");
  };
  const offNeed = commands.define(NEED, {
    title: () => text(deps.language(), "appsNeed"),
    owner: "desk",
    run: async (args, { caller }) => {
      allowed(caller);
      return neededOf(appOf(args), deps.apps(), deps.language(), catalog);
    },
  });
  const offInstall = commands.define(INSTALL_OFFICIAL, {
    title: () => text(deps.language(), "appsInstallOfficial"),
    owner: "desk",
    run: async (args, { caller }) => {
      allowed(caller);
      const app = appOf(args);
      if (!catalog.some((one) => one.id === app))
        throw new CommandError(
          "failed",
          `${app} is not an official app: the person can get it in Settings › Market`,
        );
      if (deps.apps().some((one) => one.id === app))
        return { id: app, installed: true, official: true, already: true };
      return installAsked({ ...deps, catalog }, app, "person");
    },
  });
  return () => {
    offNeed();
    offInstall();
  };
}

/** The commands on a desk: its apps as the hub lists them, its language and notices. */
export function installNeeded(
  ctx: { hub: { apps: readonly AppInfo[]; commands: Pick<Commands, "define"> } } & {
    bridge: Pick<BridgeClient, "call">;
    language?: () => Language;
  },
  notify: Asked["notify"],
): { dispose(): void } {
  const dispose = defineNeeded(ctx.hub.commands, {
    bridge: ctx.bridge,
    apps: () => ctx.hub.apps,
    language: () => ctx.language?.() ?? "en",
    ...(notify ? { notify } : {}),
  });
  return { dispose };
}
