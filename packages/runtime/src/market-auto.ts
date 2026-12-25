/**
 * Market apps that update by themselves (ADR 0914). After each read of the markets (ADR 0913) the
 * desk installs the updates the core marked `automatic`: a signed market's key checked it, it comes
 * from the market and publisher of the installed version, its version is higher, it asks nothing
 * new, this desk can run it and the app's updates are automatic. The desk adds one rule of its own:
 * the app is not in use, it has no open window. One in use is left for a later read. Each update is
 * noted with Go back (app.go_back, ADR 0912); a failed one is left to the notice that asks. Safe mode
 * and desk.market.auto-update off install nothing. Go back is the person's, from the notice or the
 * palette, never an agent's or an app's.
 */
import type { MarketListing, SettingContribution } from "@endue-ai/bridge";
import { worded } from "@endue-ai/ui";
import { CommandError } from "./commands";
import { moduleText } from "./i18n/messages";
import type { NoticeInput } from "./notify";
import * as catalogs from "./policies/catalogs";
import type { DeskContext } from "./policies/context";
import { notBack, panelNotice } from "./settings-ui/market-words";

const text = moduleText("policies", catalogs);
const SCOPE = { permission: "app:manage" } as const;

export const AUTO_UPDATE = "desk.market.auto-update";
/** The notice's Go back: a desk command only the person runs. */
export const GO_BACK_COMMAND = "desk.market.go-back";

export const MARKET_AUTO_SETTINGS: Record<string, SettingContribution> = {
  [AUTO_UPDATE]: {
    kind: "boolean",
    default: true,
    description:
      "Install a market app's update by itself when it changes nothing for the person (ADR 0914): its market's signature checked it, it comes from the market and publisher the app came from, its version is higher, it asks for no new permission and the app has no open window. Each update is noted with Go back. Off, every update asks, as each app's own Updates choice can.",
  },
};

export interface AutoDeps {
  notify(input: NoticeInput): void;
  /** This start runs in safe mode: nothing installs by itself. */
  safe?: boolean;
}

export interface MarketAuto {
  /** Install the automatic updates among `listings`: the ids of the apps it updated. */
  update(listings: readonly MarketListing[]): Promise<Set<string>>;
  dispose(): void;
}

export function installMarketAuto(
  ctx: Pick<DeskContext, "hub" | "bridge" | "language" | "hasWindow">,
  deps: AutoDeps,
): MarketAuto {
  const { bridge, hub } = ctx;
  const lang = () => ctx.language?.() ?? "en";
  let stopped = false;

  const update = async (listings: readonly MarketListing[]) => {
    const updated = new Set<string>();
    if (deps.safe || hub.settings.get<unknown>(AUTO_UPDATE, true) === false) return updated;
    for (const { entry, market, installed, automatic } of listings) {
      // Not in use: without a way to tell, it waits as one in use does.
      if (stopped || automatic !== true || entry.kind !== "app") continue;
      if (ctx.hasWindow?.(entry.id) ?? true) continue;
      try {
        await bridge.call("app.install", {
          id: entry.id,
          market,
          accept: entry.permissions ?? [],
          sha256: entry.sha256,
          // Settings › Apps says it came by itself (ADR 0930).
          why: "automatic",
          scope: SCOPE,
        });
      } catch {
        continue;
      }
      updated.add(entry.id);
      const l = lang();
      const app = entry.name || entry.id;
      deps.notify({
        caller: "desk",
        level: "info",
        title: text(l, "marketAutoTitle", { app, version: entry.version }),
        body: text(l, "marketAutoBody", { previous: installed ?? "" }),
        actions: [
          { label: text(l, "marketAutoBack"), command: GO_BACK_COMMAND, args: { app: entry.id } },
        ],
      });
    }
    return updated;
  };

  const off = hub.commands.define(GO_BACK_COMMAND, {
    title: () => text(lang(), "marketBackCommand"),
    owner: "desk",
    run: async (args, { caller }) => {
      if (caller && caller !== "desk")
        throw new CommandError("failed", "Go back is the person's: on the notice or in Settings");
      const id = (args as { app?: unknown } | undefined)?.app;
      // From the palette, with no app named: Settings › Market, where each app says its own.
      if (typeof id !== "string") return hub.commands.run("desk.market.open");
      const l = lang();
      try {
        const back = await bridge.call("app.go_back", { app: id, scope: SCOPE });
        const app = back.app.manifest?.name ?? id;
        deps.notify({
          caller: "desk",
          level: "success",
          title: text(l, "marketWentBack", { app, version: back.to }),
        });
        return { app: id, from: back.from, to: back.to };
      } catch (error) {
        // Only a gesture runs this, and it says why (`runGesture`): a notice here would say it twice.
        const app = hub.apps.find((one) => one.id === id)?.manifest?.name ?? id;
        const said = text(l, "marketBackFailed", { app });
        throw new CommandError(
          "failed",
          worded(said, panelNotice(notBack(error, l), l), l).message,
        );
      }
    },
  });

  return {
    update,
    dispose: () => {
      stopped = true;
      off();
    },
  };
}
