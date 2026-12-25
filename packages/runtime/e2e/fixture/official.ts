// ?official=1 on the desk page (ADR 0901): Docker, an official app this release lists and the desk
// does not hold. market.list offers it from the release (signer `release`); app.install lands it
// as the core does, with what it declares granted and Eris named as who asked (ADR 0930); app.remove
// takes it back with every grant it held, through the stub's own grants, as the core's
// `removes_an_official_install_with_its_grants` proves of the real one. Once installed, the app
// registers its first command as its page does when it mounts, and the removal takes it away.
// Never shipped.
import type { AppManifest, MarketListing, Permission, StubHandlers } from "@endue-ai/bridge";
import type { BrowserCore } from "../../src/bridge/core";

/** An official app in the build's catalog (src/official/catalog.generated.json). */
export const OFFICIAL = "endue.docker";

const MANAGE = { permission: "perm:manage" } as const;
/** The command its page registers once it mounts. */
const COMMAND = { id: "endue.docker.containers", title: "Docker: containers" };

const PERMISSIONS: Permission[] = [
  { permission: "proc:spawn", commands: ["docker"] },
  { permission: "ui:notify" },
  { permission: "shell:open", schemes: ["http", "https"] },
];

const manifest: AppManifest = {
  id: OFFICIAL,
  name: "Docker",
  version: "0.1.0",
  kind: "ui",
  entry: "ui/index.html",
  surfaces: [{ id: "main", title: "Docker", placement: "center" }],
  permissions: PERMISSIONS,
};

export function officialHandlers(core: () => BrowserCore): StubHandlers {
  const listing: MarketListing = {
    market: "https://releases.endue.test/v1/apps.json",
    entry: {
      id: OFFICIAL,
      kind: "app",
      name: "Docker",
      version: "0.1.0",
      publisher: "Team endue",
      license: "Apache-2.0",
      url: "https://releases.endue.test/v1/endue.docker-0.1.0.desk-app",
      sha256: "d".repeat(64),
      size: 900_000,
      permissions: PERMISSIONS,
    },
    verified: true,
    signer: "release",
    state: "available",
    added: PERMISSIONS,
  };
  const changed = (app: string, change: "installed" | "removed") =>
    queueMicrotask(() =>
      core().stub.emit({ event: "app.changed", data: { app, change, revision: 1 } }),
    );
  return {
    "market.list": () => ({ entries: [structuredClone(listing)], problems: [] }),
    "app.install": async (params) => {
      const { id, accept } = params;
      if (id !== OFFICIAL) throw new Error(`no listing ${id}`);
      const { client, apps } = core();
      for (const permission of accept ?? [])
        await client.call("perm.grant", {
          caller: id,
          permission,
          duration: "always",
          scope: MANAGE,
        });
      const app = {
        id,
        status: "ready" as const,
        enabled: true,
        builtIn: false,
        revision: 1,
        manifest,
        origin: "official" as const,
        installed: { at: new Date().toISOString(), why: params.why ?? ("person" as const) },
      };
      apps.push(app);
      Object.assign(listing, { state: "installed", installed: listing.entry.version });
      changed(id, "installed");
      setTimeout(() => void client.call("cmd.register", COMMAND, { caller: id }), 0);
      return { app: structuredClone(app) };
    },
    "app.remove": async (params) => {
      const { client, apps } = core();
      const at = apps.findIndex((a) => a.id === params.app);
      if (at < 0) throw new Error(`no app ${params.app}`);
      apps.splice(at, 1);
      await client.call("cmd.unregister", { id: COMMAND.id }, { caller: params.app });
      const { grants } = await client.call("perm.list", { caller: params.app, scope: MANAGE });
      for (const { grant } of grants)
        await client.call("perm.revoke", { grantId: grant.grantId, scope: MANAGE });
      Object.assign(listing, { state: "available", installed: undefined });
      changed(params.app, "removed");
      return {};
    },
  };
}
