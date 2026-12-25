/**
 * desk.market.get (ADR 0865): Settings › Market opened at an app's detail (`{ app }`) or at a group's
 * row (`{ group }`); an id the markets do not offer opens the list with a line that says so. It
 * answers the person (a run without a caller) and the desk's own launcher, palette and first run, and
 * refuses every other caller, agents and routines included, before anything opens. It is no agent's
 * tool: Eris's way to an install stays desk.market.install, with its review (ADR 0839) or at once
 * for an official app the person asked for (ADR 0901). With `wait: true` beside `group` it answers
 * once the group's review it opened is settled (Cancel, the end of the run Install started, or the
 * panel gone), and at once where it opened none (#1845). `{ apps }`, read
 * only without `app` and `group`, opens the review of the official apps a desk had (#1848): for the
 * person alone, with only the ids the build's catalog lists, each once, in the catalog's order.
 */
import { CommandError, type Commands } from "../commands";
import { officialApps } from "../official/catalog";
import type { SettingsLanguage } from "./copy";
import { HAD_GROUP, say } from "./market-words";

export interface MarketTarget {
  app?: string;
  group?: string;
  /** The official apps a desk had, by id: the review of "Apps you had" (#1848). */
  apps?: string[];
  /** With `group`: answer once the review it opens is settled, not once it is drawn. */
  wait?: boolean;
}

/** The desk's own apps that may open the market at an entry, besides the person. */
export const MARKET_OPENERS: ReadonlySet<string> = new Set([
  "endue.launcher",
  "endue.palette",
  "endue.onboarding",
]);

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
/** The ids of the build's catalog `value` names, each once, in the catalog's order. */
const catalogIds = (value: unknown) => {
  const named = new Set(Array.isArray(value) ? value : []);
  return officialApps.filter(({ id }) => named.has(id)).map(({ id }) => id);
};

export function defineMarketGet(
  commands: Pick<Commands, "define">,
  language: SettingsLanguage,
  show: (target: MarketTarget) => unknown,
): () => void {
  return commands.define("desk.market.get", {
    title: () => say(language, "getTitle"),
    owner: "desk",
    keywords: ["market", "app", "install"],
    run: async (args, { caller }) => {
      if (caller !== undefined && !MARKET_OPENERS.has(caller))
        throw new CommandError(
          "failed",
          "desk.market.get answers only the person and the desk's launcher, palette and first run",
        );
      const given = (args ?? {}) as Record<string, unknown>;
      const app = text(given.app);
      const group = app === undefined ? text(given.group) : undefined;
      // "Apps you had" opens only through `{ apps }`, never by its group id.
      if (group === HAD_GROUP) throw new CommandError("failed", "Name the apps you had with apps");
      const wait = group !== undefined && given.wait === true;
      const asked = app === undefined && group === undefined && given.apps !== undefined;
      if (asked && caller !== undefined)
        throw new CommandError("failed", "desk.market.get { apps } answers only for the person");
      const apps = asked ? catalogIds(given.apps) : [];
      if (asked && apps.length === 0)
        throw new CommandError("failed", "desk.market.get { apps } names no official app");
      await show({
        ...(app ? { app } : {}),
        ...(group ? { group } : {}),
        ...(apps.length ? { apps } : {}),
        ...(wait ? { wait } : {}),
      });
    },
  });
}
