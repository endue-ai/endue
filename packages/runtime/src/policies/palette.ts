/**
 * desk.palette's side in the runtime: `desk.palette.providers`, the palette providers the enabled
 * apps contribute (`contributes.paletteProviders`), in layer order. desk.palette reads it when it
 * opens, as it reads `desk.keys.list`, and asks each provider as the person types. One whose app
 * has no window is left out: to answer, the app would open one as the person types (ADR 0456). The
 * desk's own come first (#304): its open windows (`desk.windows.find`, `arrange/find.ts`) and its
 * settings (`desk.settings.find`, `settings-ui/find.ts`), each while its command is there.
 * `desk.search` also reads this computer's index when its caller names the group (ADR 0663).
 */
import type { BridgeClient, PaletteResult, PaletteResults } from "@endue-ai/bridge";
import { WORKSPACE_TOOLS } from "../agent-specs";
import { hasSurface } from "../apps-launch";
import { type DeskContext, disposer, type Installed } from "./context";

/** The desk's own providers, in the order the palette shows their groups. */
export const DESK_PROVIDERS = [
  { command: "desk.windows.find", title: "Windows", owner: "desk" },
  { command: "desk.settings.find", title: "Settings", owner: "desk" },
] as const;

/**
 * The system index's group: never a palette provider, since the palette asks the index itself.
 * Asked only when a caller of its own names it, and as that caller, so the core's rules for it
 * hold: an agent's results leave out the desk's own folders, and its open only shows the file.
 */
const SYSTEM = { provider: "search.system", title: "This computer", names: ["system"] } as const;
const SEARCH_SYSTEM = { permission: "search:system" } as const;

export function installPalette(
  ctx: Pick<DeskContext, "hub" | "hasWindow"> & Partial<Pick<DeskContext, "bridge">>,
): Installed {
  const { hub, bridge } = ctx;
  const offs = disposer();
  /** Whether a provider answers without opening a window: the desk does, as does an open app. */
  const runs = ({ command }: { command: string }) => {
    const app = hub.commands.providerOf(command);
    const pages = hub.apps.some((p) => p.id === app && hasSurface(p, true));
    return !pages || !app || ctx.hasWindow?.(app) !== false;
  };
  const providers = () => [
    ...DESK_PROVIDERS.filter((p) => hub.commands.has(p.command)).map((p) => ({ ...p })),
    ...hub.policy.paletteProviders.map(({ command, title, owner }) => ({ command, title, owner })),
  ];
  offs.add(
    hub.commands.define("desk.palette.providers", {
      title: "List the palette's providers",
      keywords: ["palette", "search", "providers"],
      owner: "desk.palette",
      run: () => providers().filter(runs),
    }),
  );
  offs.add(
    hub.commands.define("desk.search", {
      title: "Search the desk",
      owner: "desk",
      agent: WORKSPACE_TOOLS.search,
      run: async (args, { caller }) => {
        const {
          query: typed,
          groups,
          limit: requested,
        } = (args ?? {}) as {
          query?: string;
          groups?: string[];
          limit?: number;
        };
        const query = typeof typed === "string" ? typed.trim().slice(0, 500) : "";
        if (query.length < 2) return { groups: [] };
        const limit = Math.min(50, Math.max(1, Number.isInteger(requested) ? (requested ?? 5) : 5));
        const names = new Set((groups ?? []).map((group) => group.toLowerCase()));
        const unsafe = new Set(
          hub.commands
            .list()
            .filter((cmd) => cmd.irreversible)
            .map((cmd) => cmd.id),
        );
        const named = ({ command, title }: { command: string; title: string }) =>
          names.has(command) || names.has(title.toLowerCase());
        const selected = providers().filter(
          (p) => !unsafe.has(p.command) && (names.size === 0 ? runs(p) : named(p)),
        );
        const results = await Promise.all(
          selected.map(async ({ command, title }) => {
            // Agent-aware providers apply their own visibility rules to the original caller.
            const agent =
              caller?.startsWith("agent:") && hub.commands.readOnly(command) ? caller : undefined;
            const answer = await hub.commands
              .run(command, { query, limit }, agent)
              .catch(() => undefined);
            return { provider: command, title, results: matches(answer) };
          }),
        );
        const system = [SYSTEM.provider, SYSTEM.title.toLowerCase(), ...SYSTEM.names];
        if (bridge && caller && system.some((name) => names.has(name))) {
          results.push({
            provider: SYSTEM.provider,
            title: SYSTEM.title,
            results: await systemHits(bridge, query, caller),
          });
        }
        let remaining = limit;
        return {
          groups: results.flatMap((group) => {
            const results = group.results.slice(0, remaining);
            remaining -= results.length;
            return results.length ? [{ ...group, results }] : [];
          }),
        };
      },
    }),
  );
  if (bridge) {
    offs.add(
      hub.commands.define("desk.search.reveal", {
        title: "Show a result of this computer's index",
        owner: "desk",
        agent: WORKSPACE_TOOLS.searchReveal,
        run: async (args, { caller }) => {
          const { id } = (args ?? {}) as { id?: unknown };
          if (typeof id !== "string" || !id) throw new Error("Name a result by its id");
          await bridge.call("search.open", { id, scope: SEARCH_SYSTEM }, { caller });
          return {};
        },
      }),
    );
  }
  return { dispose: offs.dispose };
}

/** This computer's index as `caller` may see it: each hit's path and kind, never its contents. */
async function systemHits(
  bridge: BridgeClient,
  query: string,
  caller: string,
): Promise<PaletteResult[]> {
  const answer = await bridge
    .call("search.system", { query: query.slice(0, 256), scope: SEARCH_SYSTEM }, { caller })
    .catch(() => undefined);
  return (answer?.hits ?? []).map((hit) => ({
    id: hit.id,
    title: hit.title,
    ...(hit.detail ? { detail: hit.detail } : {}),
    kind: hit.kind,
    actions: [{ command: "desk.search.reveal", title: "Show", args: { id: hit.id } }],
  }));
}

function matches(value: unknown): PaletteResult[] {
  const results = (value as Partial<PaletteResults> | undefined)?.results;
  if (!Array.isArray(results)) return [];
  return results
    .slice(0, 50)
    .filter(
      (item) =>
        item &&
        typeof item.id === "string" &&
        typeof item.title === "string" &&
        Array.isArray(item.actions) &&
        item.actions.length > 0 &&
        item.actions.every(
          (action) =>
            action && typeof action.command === "string" && typeof action.title === "string",
        ),
    );
}
