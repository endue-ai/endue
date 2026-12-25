/**
 * An official app the person asked for, installed at once (ADR 0901). The core marks Eris's
 * `desk.market.install` `officialAsked` only for the app it offered for the person's own words in
 * that turn, below the approval level `every`; then the runtime installs this release's listing
 * (signer `release`, not installed) with the permissions it declares and the bundle it names, with
 * no review, and posts a notice on the runtime's status line that names the app and offers Undo
 * (the desk holds no `ui:notify`: its notices are its own). Undo removes the app and what
 * its install made (folder, grants, store, lock line), asking first when its window holds unsaved
 * work, and counts as the person's no for the day. Only the person runs Undo, from the notice. An
 * Undo pressed later from the history, once the person has installed the app again themselves,
 * leaves their install and says where to remove it.
 */
import type { AppInfo, BridgeClient, Language, MarketListing } from "@endue-ai/bridge";
import { worded } from "@endue-ai/ui";
import { MANAGE_APPS } from "../apps-launch";
import { CommandError, type Commands } from "../commands";
import { moduleText } from "../i18n/messages";
import type { NoticeInput } from "../notify";
import * as catalogs from "../policies/catalogs";
import { notInstalled, panelNotice, say } from "../settings-ui/market-words";
import { type OfficialApp, officialApps } from "./catalog";

/** The notice's Undo: a desk command only the person runs. */
export const UNDO_INSTALL = "desk.market.undo-install";

const text = moduleText("policies", catalogs);

export interface Asked {
  bridge: Pick<BridgeClient, "call">;
  /** The desk's language, for the notice. */
  language: () => Language;
  /** The build's catalog; a test gives its own. */
  catalog?: readonly OfficialApp[];
  /** The runtime's notices; without it the install posts none. */
  notify?: (input: NoticeInput) => void;
}

/** What the install answers Eris. */
export interface OfficialInstalled {
  id: string;
  installed: true;
  official: true;
  /** It was installed before: nothing was done. */
  already?: true;
  /** It installed, but did not start: why. */
  failed?: string;
}

/** The installs going on, by app id, for each bridge: a second request joins the first. */
const going = new WeakMap<object, Map<string, Promise<OfficialInstalled>>>();

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Install official app `id` at once, as the core's `officialAsked` lets the runtime. */
/** Who asked: Eris for the person's words, or the person's own press; the core keeps it (ADR 0930). */
export type AskedBy = "eris" | "person";

export function installAsked(deps: Asked, id: string, by: AskedBy): Promise<OfficialInstalled> {
  const mine = going.get(deps.bridge) ?? new Map<string, Promise<OfficialInstalled>>();
  going.set(deps.bridge, mine);
  const ongoing = mine.get(id);
  if (ongoing) return ongoing;
  const done = install(deps, id, by).finally(() => mine.delete(id));
  mine.set(id, done);
  return done;
}

async function install(deps: Asked, id: string, by: AskedBy): Promise<OfficialInstalled> {
  const { bridge } = deps;
  const app = (deps.catalog ?? officialApps).find((a) => a.id === id);
  const name = app?.names.en ?? id;
  const lang = deps.language();
  /** Eris passes the reason on in her own words; the person, who pressed, reads it in the desk's. */
  const refused = (why: string, read: unknown) => {
    const title = say(lang, "notInstalled", { name: app?.names[lang] ?? name });
    const told = `${name} was not installed: ${why}. Tell the person plainly.`;
    return new CommandError("failed", by === "eris" ? told : worded(title, read, lang).message);
  };
  const { entries, problems } = await bridge
    .call("market.list", { scope: MANAGE_APPS })
    .catch((error: unknown) => {
      throw refused(`the market could not be read (${reason(error)})`, error);
    });
  const listing = entries.find(
    (l: MarketListing) => l.entry.id === id && l.entry.kind === "app" && l.signer === "release",
  );
  const elsewhere = entries.some((l) => l.entry.id === id);
  if (!listing && !elsewhere) {
    const unread = problems.map((p) => p.message).join("; ");
    throw unread
      ? refused(`the official list could not be read (${unread})`, { code: "offline" })
      : refused("it is not on this release's list", text(lang, "officialNotListed"));
  }
  if (listing?.state === "installed") return { id, installed: true, official: true, already: true };
  // Another market's listing, or an update: the person's review in Settings › Market decides.
  if (listing?.state !== "available")
    throw refused(
      "it is not this release's app to install at once: the person can get it in Settings › Market",
      text(lang, "officialInMarket"),
    );
  let installed: AppInfo;
  try {
    ({ app: installed } = await bridge.call("app.install", {
      id,
      market: listing.market,
      accept: listing.entry.permissions ?? listing.added,
      sha256: listing.entry.sha256,
      ...(by === "eris" ? { why: "eris" as const } : {}),
      scope: MANAGE_APPS,
    }));
  } catch (error) {
    throw refused(reason(error), panelNotice(notInstalled(error, name, lang), lang));
  }
  const failed =
    installed.status === "failed" ? (installed.error ?? "it did not start") : undefined;
  const shown = app?.names[lang] ?? app?.names.en ?? listing.entry.name ?? id;
  deps.notify?.({
    caller: "desk",
    title: text(lang, failed ? "officialNotStarted" : "officialInstalled", { app: shown }),
    level: failed ? "warning" : "success",
    actions: [{ label: text(lang, "officialUndo"), command: UNDO_INSTALL, args: { app: id } }],
  });
  return { id: installed.id, installed: true, official: true, ...(failed ? { failed } : {}) };
}

export interface UndoDeps extends Asked {
  /** Asks the person before a window with unsaved work closes; false when they keep it. */
  confirmClose(app: string): Promise<boolean>;
  /** Keeps the person's no to the app for today. */
  decline(app: string): Promise<void>;
}

/** The notice's Undo of an official app installed at once. */
export function defineOfficialUndo(commands: Pick<Commands, "define">, deps: UndoDeps) {
  const { bridge } = deps;
  return commands.define(UNDO_INSTALL, {
    title: () => text(deps.language(), "officialUndoCommand"),
    owner: "desk",
    run: async (args, { caller }) => {
      const app = (args as { app?: unknown } | undefined)?.app;
      if ((caller && caller !== "desk") || typeof app !== "string")
        throw new CommandError("failed", "Use Undo on the notice of the install");
      if (!(deps.catalog ?? officialApps).some((a) => a.id === app))
        throw new CommandError("failed", `${app} is not an official app`);
      const { apps } = await bridge.call("app.list", { scope: MANAGE_APPS });
      const found = apps.find((a) => a.id === app);
      // The person installed it again since: this notice's install is gone, theirs is not its own.
      if (found?.installed?.why === "person") {
        const lang = deps.language();
        const names = (deps.catalog ?? officialApps).find((a) => a.id === app)?.names;
        const shown = names?.[lang] ?? names?.en ?? app;
        deps.notify?.({
          caller: "desk",
          level: "info",
          title: text(lang, "officialUndoAgain", { app: shown }),
        });
        return { app, removed: false, again: true };
      }
      const held = found !== undefined;
      if (held) {
        if (!(await deps.confirmClose(app)))
          throw new CommandError("cancelled", `The person kept ${app}: nothing was removed`);
        await bridge.call("app.remove", { app, scope: MANAGE_APPS });
      }
      await deps.decline(app);
      return { app, removed: held };
    },
  });
}
