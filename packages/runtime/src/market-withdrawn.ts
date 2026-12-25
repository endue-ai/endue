/**
 * Installed market apps their market withdrew (ADR 0915). A signed market's withdrawn list turns
 * the version off at the read that finds it (ADR 0836), and market.list names every such app at
 * every read (`withdrawn`). After each read of ADR 0913 the desk tells each app and version once:
 * a warning with its market's reason, Go back (`desk.market.go-back`, ADR 0912) when an earlier
 * version is kept, and Show. It tells with update notices off and in safe mode too, because the app
 * is off either way. The versions told are kept in the store; one no longer named is forgotten.
 */
import type { MarketWithdrawn } from "@endue-ai/bridge";
import { moduleText } from "./i18n/messages";
import { GO_BACK_COMMAND } from "./market-auto";
import type { NoticeInput } from "./notify";
import * as catalogs from "./policies/catalogs";
import type { DeskContext } from "./policies/context";

const text = moduleText("policies", catalogs);
/** The store's record: the withdrawn versions told, as `id@version`. */
export const WITHDRAWN_TOLD_KEY = "market.withdrawn.told";

/** What tells the withdrawn apps a read names: one per start of the desk, which reads the store once. */
export function tellWithdrawn(
  ctx: Pick<DeskContext, "hub" | "bridge" | "language">,
  notify: (input: NoticeInput) => void,
): (withdrawn: readonly MarketWithdrawn[]) => Promise<void> {
  const { bridge } = ctx;
  /** The versions told: read from the store once, and kept in this start when the store fails. */
  let told: string[] | undefined;
  const nameOf = (id: string) => ctx.hub.apps?.find((app) => app.id === id)?.manifest?.name || id;

  return async (withdrawn) => {
    if (!told) {
      let value: unknown;
      try {
        ({ value } = await bridge.call("store.get", { key: WITHDRAWN_TOLD_KEY }));
      } catch {}
      told ??= Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    }
    const before = told;
    const now = withdrawn.map(({ app, version }) => `${app}@${version}`);
    const lang = ctx.language?.() ?? "en";
    for (const gone of withdrawn) {
      if (before.includes(`${gone.app}@${gone.version}`)) continue;
      const back = gone.previous
        ? [
            {
              label: text(lang, "marketWithdrawnBack", { version: gone.previous }),
              command: GO_BACK_COMMAND,
              args: { app: gone.app },
            },
          ]
        : [];
      notify({
        caller: "desk",
        level: "warning",
        title: text(lang, "marketWithdrawnTitle", { app: nameOf(gone.app), version: gone.version }),
        body: text(lang, "marketWithdrawnBody", { reason: gone.reason }),
        actions: [...back, { label: text(lang, "marketUpdatesShow"), command: "desk.market.open" }],
      });
    }
    told = now;
    if (now.join("\n") === before.join("\n")) return;
    await bridge.call("store.set", { key: WITHDRAWN_TOLD_KEY, value: now }).catch(() => {});
  };
}
