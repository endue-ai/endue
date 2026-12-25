/**
 * desk.apps.official (ADR 0866): the official apps a desk can download, from the catalog the build
 * carries (`catalog.ts`), each with its name in the desk's language, its icon, its groups and
 * whether app.list holds it; and the release's groups, each with its name as Settings › Market says
 * it and its apps, in the catalog's order. It reads app.list and nothing else: never the network,
 * never a market, so the launcher draws "Get more apps" offline. It is no agent's tool.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { MANAGE_APPS } from "../apps-launch";
import type { Commands } from "../commands";
import { moduleText } from "../i18n/messages";
import * as catalogs from "../policies/catalogs";
import { groupText } from "../settings-ui/market-words";
import { type OfficialApp, officialApps } from "./catalog";

const text = moduleText("policies", catalogs);

export interface OfficialAnswer {
  apps: Array<{
    id: string;
    name: string;
    icon: string | null;
    groups: string[];
    installed: boolean;
  }>;
  groups: Array<{ id: string; name: string; apps: string[] }>;
}

/** The official apps and their groups, `installed` from the ids app.list holds. */
export function officialAnswer(
  installed: ReadonlySet<string>,
  language: Language,
  catalog: readonly OfficialApp[] = officialApps,
): OfficialAnswer {
  /** Each group by id, in the order the catalog first names it. */
  const groups = new Map<string, string[]>();
  for (const app of catalog)
    for (const group of app.groups) groups.set(group, [...(groups.get(group) ?? []), app.id]);
  return {
    apps: catalog.map((app) => ({
      id: app.id,
      name: app.names[language] ?? app.names.en,
      icon: app.icon,
      groups: [...app.groups],
      installed: installed.has(app.id),
    })),
    groups: [...groups].map(([id, apps]) => ({ id, name: groupText(language, id), apps })),
  };
}

export function defineOfficialApps(
  commands: Pick<Commands, "define">,
  bridge: Pick<BridgeClient, "call">,
  language: () => Language,
): () => void {
  return commands.define("desk.apps.official", {
    title: () => text(language(), "appsOfficial"),
    owner: "desk",
    run: async () => {
      const { apps } = await bridge.call("app.list", { scope: MANAGE_APPS });
      return officialAnswer(new Set(apps.map((app) => app.id)), language());
    },
  });
}
