// Settings › Market under test: listings shaped as the core's market.list answers them, and the panel
// mounted over a stub bridge that records every call it is given.
import { BridgeClient, browserStub, type MarketListing, type StubHandlers } from "@endue-ai/bridge";
import type { SettingsLanguage } from "./copy";
import { mountMarket } from "./market";

/** The endue index, trusted by its place (ADR 0107): verified, and no key signed it. */
export const ENDUE =
  "https://raw.githubusercontent.com/endue-ai/endue/main/market/views/index.json";
/** A signed market (ADR 0836) when its listings say `signer: "market"`; any index otherwise. */
export const ACME = "https://market.acme.test/index.json";
/** The desk's own release list (ADR 0861). */
export const RELEASE = "https://releases.endue.test/v1/apps.json";

export function listing(
  id: string,
  kind: MarketListing["entry"]["kind"],
  market: string,
  more: Partial<MarketListing> = {},
  entry: Partial<MarketListing["entry"]> = {},
): MarketListing {
  return {
    market,
    verified: market !== ACME,
    ...(market === RELEASE ? { signer: "release" as const } : {}),
    state: "available",
    added: [],
    ...more,
    entry: {
      id,
      kind,
      name: id.split(".")[1] ?? id,
      version: "1.0.0",
      publisher: market === ACME ? "Acme" : "Team endue",
      license: "CC0-1.0",
      url: `${id}.desk-app`,
      sha256: id.length.toString(16).padStart(64, "0"),
      size: 100,
      ...entry,
    },
  };
}

export function mountWith(
  entries: MarketListing[],
  more: StubHandlers = {},
  language: SettingsLanguage = "en",
) {
  const calls: Array<{ method: string; params: unknown }> = [];
  let lists = 0;
  const bridge = new BridgeClient(
    browserStub({
      "market.list": () => {
        lists += 1;
        return { entries: structuredClone(entries), problems: [] };
      },
      "app.install": (params) => {
        calls.push({ method: "app.install", params });
        const found = entries.find((e) => e.entry.id === params.id);
        if (found) Object.assign(found, { state: "installed", installed: found.entry.version });
        return {
          app: { id: params.id, status: "ready", enabled: true, builtIn: false, revision: 1 },
        };
      },
      ...more,
    }),
  );
  const panel = mountMarket({ bridge, language });
  document.body.append(panel.el);
  return { panel, calls, lists: () => lists };
}

export const byEntry = (el: ParentNode, id: string) => {
  const found = el.querySelector<HTMLElement>(`[data-entry="${id}"]`);
  if (!found) throw new Error(`no row for ${id}`);
  return found;
};
export const button = (el: ParentNode, label: string) =>
  [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label);
export const search = (el: ParentNode, text: string) => {
  const find = el.querySelector<HTMLInputElement>("input[type=search]");
  if (!find) throw new Error("no search field");
  find.value = text;
  find.dispatchEvent(new Event("input"));
};
