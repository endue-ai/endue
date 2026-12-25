/**
 * Packs in Make with Eris (ADR 0108): "Set up GitHub" (or "깃허브 연결해줘") names a service; the
 * desk finds a pack for it (installed, else in the markets, by its services, name or tags), shows on
 * the proposal card what it brings, and on Apply installs it when the desk lacks it, turns it and its
 * apps on and switches to its profile. Then it leaves the person in front of the next step: while
 * its first connector has no account, Settings, Connections on it, with what the pack opens waiting
 * on the card (an overlay would cover the token form); else what it opens. Undo takes back what Apply
 * did (`pack-undo.ts`). With no service named, desk.pack.setup asks which (`setUpPack`). Nothing here
 * asks the brain: a pack is data the desk already has.
 */
import type { AppInfo, AppManifest, BridgeClient, MarketListing } from "@endue-ai/bridge";
import { failureNotice } from "@endue-ai/ui";
import { permissionWords } from "../describe/words";
import type { Speaks } from "../i18n/messages";
import type { NoticeInput } from "../notify";
import { ALIAS_OPENERS, aliasAllowed } from "../policy";
import type { Card, CardContent } from "./card";
import { proposeWords } from "./copy";
import { enabledOn, takeBack } from "./pack-undo";

const SCOPE = { permission: "app:manage" } as const;
const CONNECTORS = { permission: "connector:manage" } as const;
const SET_UP =
  /^\s*(?:please\s+)?(?:set\s*up|hook\s+up|connect)\s+(?:my\s+|the\s+)?(.+?)\s*[.!?]*\s*$/i;
const KO =
  /^\s*(.+?)\s*(?:을|를)?\s*(?:연결|세팅|셋업|설정)\s*(?:해\s*줘|해줘|해 주세요|해주세요)\s*[.!?]*\s*$/;

/** The service a "set up …" sentence names, lowercased, or null when it names none. */
export function serviceOf(text: string): string | null {
  const said = SET_UP.exec(text) ?? KO.exec(text);
  const service = said?.[1]?.trim().toLowerCase();
  return service ? service : null;
}

/** `language` is the desk's, for the card and the notices. */
export interface PackDeps extends Speaks {
  bridge: BridgeClient;
  commands: { run(id: string, args?: unknown): Promise<unknown>; has?(id: string): boolean };
  card: Card;
  notify(input: NoticeInput): void;
}

export type PackOutcome =
  | { status: "applied"; id: string }
  | { status: "discarded" }
  | { status: "none" };

/** What a pack is called by: its services, its name, its id's last part, its tags. */
const names = (manifest: AppManifest | undefined, tags: string[] = []) =>
  [
    ...(manifest?.pack?.services ?? []),
    manifest?.name ?? "",
    manifest?.id
      .split(".")
      .pop()
      ?.replace(/^pack-/, "") ?? "",
    ...tags,
  ].map((n) => n.toLowerCase());

/**
 * desk.pack.setup { service }: the pack for the service. With none (the palette runs it so), it asks
 * which through desk.palette.pick and answers at once, as desk.propose does: the palette cannot show
 * its own pick while it waits for the command.
 */
export function setUpPack(
  deps: PackDeps,
  args: unknown,
): Promise<PackOutcome> | { status: "asking" } {
  const { service } = (args ?? {}) as { service?: unknown };
  if (typeof service === "string" && service.trim()) return proposePack(deps, service.trim());
  if (!deps.commands.has?.("desk.palette.pick"))
    throw new Error("Say which service to set up, as in “Set up GitHub”.");
  void askService(deps)
    .then((said) => (said ? proposePack(deps, said) : undefined))
    .catch((error: unknown) =>
      deps.notify({
        caller: "desk",
        title: proposeWords(deps)("setUpFailed"),
        body: failureNotice(error, deps.language?.()),
        level: "error",
      }),
    );
  return { status: "asking" };
}

/** Which service: a pack on the desk picked, or one typed (a sentence to Eris counts); "" backs out. */
async function askService(deps: PackDeps): Promise<string> {
  const { bridge, commands } = deps;
  const say = proposeWords(deps);
  const apps = (await bridge.call("app.list", { scope: SCOPE })).apps;
  const items = apps
    .filter((p) => p.manifest?.kind === "pack")
    .map((p) => ({
      id: p.manifest?.pack?.services?.[0] ?? p.id,
      label: p.manifest?.name ?? p.id,
      detail: p.manifest?.description ?? "",
    }));
  const picked = await commands
    .run("desk.palette.pick", {
      title: say("setUpPick"),
      placeholder: say("setUpExample"),
      items,
      free: true,
    })
    .catch((error: { code?: string }) => {
      if (error.code === "cancelled") return "";
      throw error;
    });
  const said = typeof picked === "string" ? picked.trim() : "";
  return serviceOf(said) ?? said;
}

/** Propose the pack for `service`, and apply it when the person says so. */
export async function proposePack(deps: PackDeps, service: string): Promise<PackOutcome> {
  const { bridge, card } = deps;
  const say = proposeWords(deps);
  const wanted = service.toLowerCase();
  const apps = (await bridge.call("app.list", { scope: SCOPE })).apps;
  const installed = apps.find(
    (p) => p.manifest?.kind === "pack" && names(p.manifest).includes(wanted),
  );
  let listing: MarketListing | undefined;
  if (!installed) {
    const market = await bridge.call("market.list", { scope: SCOPE }).catch(() => undefined);
    listing = market?.entries.find(
      (e) =>
        e.entry.kind === "pack" &&
        names(undefined, [e.entry.name, ...(e.entry.tags ?? [])]).includes(wanted),
    );
  }
  // A pack this desk is too old for is not proposed; the note says which endue it needs (ADR 0910).
  if (!installed && listing?.needs) {
    deps.notify({
      caller: "desk",
      title: say("packNeeds", { name: listing.entry.name, version: listing.needs }),
      body: say("packNeedsBody"),
      level: "info",
    });
    return { status: "none" };
  }
  if (!installed && !listing) {
    deps.notify({
      caller: "desk",
      title: say("packNone", { service }),
      body: say("packNoneBody"),
      level: "info",
    });
    return { status: "none" };
  }
  const title = installed?.manifest?.name ?? listing?.entry.name ?? service;
  const content = {
    kind: "pack" as const,
    title: say("packTitle", { name: title }),
    rows: rowsOf(installed, apps, listing, deps),
  };
  const market = listing?.verified ? "packMarket" : "packMarketUnverified";
  const choice = await card.preview(content, say(installed ? "packHere" : market));
  if (choice.choice !== "apply") {
    card.close();
    return { status: "discarded" };
  }
  return applyPack(deps, { installed, listing, title, content });
}

interface Found {
  /** The pack on the desk, or none when it comes from `listing`. */
  installed: AppInfo | undefined;
  listing: MarketListing | undefined;
  title: string;
  content: CardContent;
}

/**
 * Apply: install, turn on, switch, then the next step in front: the token form while the connector
 * has no account (what the pack opens waits on the card), else what it opens. The card says what was
 * applied before the form opens, so closing the form gives the focus back to it.
 */
async function applyPack(deps: PackDeps, found: Found): Promise<PackOutcome> {
  const { bridge, commands, card } = deps;
  const { installed, listing, title, content } = found;
  const say = proposeWords(deps);
  // What Undo puts back: the profile in force and the apps on.
  const profiles = (await commands.run("desk.profiles.list").catch(() => undefined)) as
    | { active?: string }
    | undefined;
  const now = (await bridge.call("app.list", { scope: SCOPE })).apps;
  const before = { profile: profiles?.active, on: enabledOn(now) };
  let pack = installed;
  if (!pack && listing) {
    const accept = listing.entry.permissions ?? listing.added;
    await bridge.call("app.install", {
      id: listing.entry.id,
      market: listing.market,
      accept,
      scope: SCOPE,
    });
    const after = (await bridge.call("app.list", { scope: SCOPE })).apps;
    pack = after.find((p) => p.id === listing?.entry.id);
  }
  const block = pack?.manifest?.pack;
  if (!pack || !block) return { status: "none" };
  for (const id of [pack.id, ...block.apps])
    await bridge.call("app.setEnabled", { app: id, enabled: true, scope: SCOPE });
  if (block.profile) await commands.run("desk.profiles.switch", { id: block.profile });
  const all = (await bridge.call("app.list", { scope: SCOPE })).apps;
  const connector = block.apps.find(
    (id) => all.find((p) => p.id === id)?.manifest?.kind === "connector",
  );
  // A pack opens what it or an app it brings provides, or the desk's opener of one of them
  // (ADR 0432): never another app's command, which would run on the desk's word. One the desk did
  // not ship opens only its own commands and the openers of the apps it names (ADR 0936).
  const mine = [pack.id, ...block.apps];
  const provides = (owner: string) => owner === pack.id || pack.builtIn;
  const opens = (block.opens ?? []).filter((open) =>
    mine.some(
      (owner) =>
        (open.command.startsWith(`${owner}.`) && provides(owner)) ||
        (ALIAS_OPENERS[open.command] !== undefined &&
          aliasAllowed(owner, false, {
            command: open.command,
            ...(open.args ? { args: open.args } : {}),
          })),
    ),
  );
  const runOpen = (open: (typeof opens)[number]) =>
    open.args === undefined ? commands.run(open.command) : commands.run(open.command, open.args);
  const token = connector !== undefined && !(await hasAccount(bridge, connector));
  if (!token) for (const open of opens) await runOpen(open);
  const titles = opens.map(
    (open) =>
      pack?.manifest?.contributes?.commands?.find((c) => c.id === open.command)?.title ??
      open.command,
  );
  const next = token
    ? opens.map((open, i) => ({
        label: say("packOpen", { name: titles[i] ?? open.command }),
        run: () =>
          runOpen(open).catch((error: unknown) =>
            deps.notify({
              caller: "desk",
              title: say("packNotOpened", { name: titles[i] ?? open.command }),
              body: failureNotice(error, deps.language?.()),
              level: "error",
            }),
          ),
      }))
    : [];
  const id = pack.id;
  const undo = () =>
    takeBack(deps, {
      pack: id,
      title,
      installed: !installed,
      ...(block.profile ? { profile: block.profile } : {}),
      before,
      after: enabledOn(all),
    });
  const views = new Intl.ListFormat(deps.language?.() ?? "en", { type: "conjunction" });
  const said = !token
    ? say("packDone", { name: title })
    : titles.length
      ? say("packTokenOpen", { name: title, views: views.format(titles) })
      : say("packToken", { name: title });
  card.applied(content, said, undo, next);
  if (token) await commands.run("desk.connectors.open", { connector });
  return { status: "applied", id };
}

/** Whether `connector` has an account that works; an error or a failed listing counts as none. */
async function hasAccount(bridge: BridgeClient, connector: string): Promise<boolean> {
  const listed = await bridge.call("connector.list", { scope: CONNECTORS }).catch(() => undefined);
  const info = listed?.connectors.find((c) => c.id === connector);
  return info?.instances.some((i) => i.status.state !== "error") ?? false;
}

/** What the card lists: the connectors and views it brings, what it opens, its layout. */
function rowsOf(
  pack: AppInfo | undefined,
  apps: AppInfo[],
  listing: MarketListing | undefined,
  desk: Speaks,
): Array<[string, string]> {
  const say = proposeWords(desk);
  if (!pack) {
    const entry = listing?.entry;
    return [
      [say("packPublisher"), entry?.publisher ?? ""],
      [say("packDescription"), entry?.description ?? ""],
      ...(listing?.added ?? []).map((permission): [string, string] => [
        say("packAllows"),
        permissionWords(permission, desk.language?.()),
      ]),
    ];
  }
  const manifest = pack.manifest;
  const block = manifest?.pack;
  const titleOf = (id: string) => apps.find((p) => p.id === id)?.manifest?.name ?? id;
  const kindOf = (id: string) => apps.find((p) => p.id === id)?.manifest?.kind;
  const commandTitle = (id: string) =>
    manifest?.contributes?.commands?.find((c) => c.id === id)?.title ?? id;
  const profile = manifest?.contributes?.profiles?.find((p) => p.id === block?.profile);
  return [
    ...(block?.apps ?? []).map((id): [string, string] => [
      say(kindOf(id) === "connector" ? "packConnector" : "packBrings"),
      titleOf(id),
    ]),
    ...(block?.opens ?? []).map((o): [string, string] => [
      say("packOpens"),
      commandTitle(o.command),
    ]),
    ...(profile ? [[say("packLayout"), profile.name] as [string, string]] : []),
  ];
}
