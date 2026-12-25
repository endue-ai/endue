/**
 * "Get developer tools" on the first run's card (ADR 0809). The survey names the apps of the
 * build's catalog's `dev-tools` group that app.list does not hold, from `officialAnswer` alone (ADR
 * 0866): never the network, never a market. Kept, the desk opens the group's review in Settings ›
 * Market once the first run has closed (`desk.market.get { group, wait }`, ADR 0865), as the desk
 * itself, without a caller; the review's Install is the person's only yes, and nothing here installs
 * or grants anything.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { MANAGE_APPS } from "../apps-launch";
import { type OfficialApp, officialApps } from "../official/catalog";
import { officialAnswer } from "../official/official-apps";

/** The release's group of developer tools. */
export const DEVTOOLS_GROUP = "dev-tools";
/** Settings › Market at an entry or a group (ADR 0865). */
export const MARKET_GET = "desk.market.get";

/**
 * The names, in `language` and the catalog's order, of the group's apps app.list does not hold.
 * None where app.list fails, every app of the group is installed, or the catalog has no such group.
 */
export async function lackingDevtools(
  core: Pick<BridgeClient, "call">,
  language: Language,
  catalog: readonly OfficialApp[] = officialApps,
): Promise<string[]> {
  try {
    const { apps } = await core.call("app.list", { scope: MANAGE_APPS });
    const answer = officialAnswer(new Set(apps.map((app) => app.id)), language, catalog);
    const group = answer.groups.find(({ id }) => id === DEVTOOLS_GROUP);
    if (!group) return [];
    return answer.apps
      .filter((app) => group.apps.includes(app.id) && !app.installed)
      .map((app) => app.name);
  } catch {
    return [];
  }
}

/**
 * Opens the group's review and settles once the person has answered it, or the market could not
 * open it: Cancel, the end of the run Install started, or Settings closed. It never fails.
 */
export async function reviewDevtools(
  run: ((id: string, args?: unknown) => Promise<unknown>) | undefined,
): Promise<void> {
  try {
    await run?.(MARKET_GET, { group: DEVTOOLS_GROUP, wait: true });
  } catch {
    // Settings › Market says its own words for a list it could not read; the walk still comes.
  }
}
