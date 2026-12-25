// desk.views' commands that act for the person, not on a view's word: reconnect a source, ask for
// the access a view's items need, and open an item's original link. The last two take only the
// desk's call and this app's own (ADR 0432): whoever else names them would put a prompt or a
// page in front of the person in this app's name. The link is opened for the view it is in (ADR
// 0948), which the engine passes along.

const CONNECTORS = /** @type {const} */ ({ permission: "connector:manage" });
/** @type {import("@endue-ai/bridge").ShellOpenPermission} */
const LINKS = { permission: "shell:open", schemes: ["http", "https", "mailto"] };

/**
 * The caller a handler's runs are made for: whoever the call was for, unless the desk (the person)
 * or `self` (the SDK's `madeFor`, here so the app's modules load without the SDK).
 * @param {import("@endue-ai/app-sdk").CommandFrom | undefined} from
 * @param {string} self
 * @returns {string | undefined}
 */
export function madeFor(from, self) {
  const asker = from?.onBehalfOf ?? from?.caller;
  return asker && asker !== "desk" && asker !== self ? asker : undefined;
}

/**
 * @param {import("@endue-ai/app-sdk").AppContext} ctx
 * @param {{ title(): string, refreshRefused(): Promise<unknown> }} view the view on screen
 */
export function wireOwnCommands(ctx, view) {
  /** Refuse a caller other than the desk and this app. */
  const ownOnly = (/** @type {import("@endue-ai/app-sdk").CommandFrom} */ from) => {
    const other = madeFor(from, ctx.appId);
    if (other) throw new Error(`${other} may not run this; it opens or asks for the person.`);
  };

  ctx.commands.on("desk.views.reconnect", async (args) => {
    const { connector, instance } = /** @type {{ connector?: string, instance?: string }} */ (
      args ?? {}
    );
    if (!connector || !instance)
      throw new Error("desk.views.reconnect needs a connector and an instance.");
    return ctx.bridge.call("connector.sync", { connector, instance, scope: CONNECTORS });
  });
  ctx.commands.on("desk.views.request-access", async (args, from) => {
    ownOnly(from);
    const { kinds, sources } = /** @type {{ kinds?: string[], sources?: string[] }} */ (args ?? {});
    const permission = /** @type {import("@endue-ai/bridge").DataReadPermission} */ ({
      permission: "data:read",
      ...(kinds ? { kinds } : {}),
      ...(sources ? { sources } : {}),
    });
    const { granted } = await ctx.perm.request(
      permission,
      ctx.messages.t("access.reason", { title: view.title() }),
    );
    if (granted) await view.refreshRefused();
    return { granted };
  });
  ctx.commands.on("desk.views.open-original", async (args, from) => {
    ownOnly(from);
    const { url, view } = /** @type {{ url?: unknown, view?: unknown }} */ (args ?? {});
    if (typeof url !== "string" || !url) throw new Error("desk.views.open-original needs a url.");
    const made = /** @type {import("@endue-ai/bridge").ViewFor} */ (
      view && typeof view === "object" ? view : { by: from?.caller ?? "desk" }
    );
    return ctx.bridge.call("shell.open", { target: url, scope: LINKS, view: made });
  });
}
