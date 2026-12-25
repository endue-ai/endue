// desk:init, the desk's first message to an app's page once it says hello (the SDK's HostMessage).
import type { AppInfo, Language } from "@endue-ai/bridge";
import type { SharedMessages } from "./apps-shared";
import { appOf } from "./instances";

/**
 * Window `id`'s init: its app, which window it is, its state and what it kept (ADR 0070), and
 * its words (ADR 0250): the desk's language as last shared, and the manifest's catalogs folder.
 */
export function initMessage(
  id: string,
  state: unknown,
  restored: unknown,
  shared: ReadonlyMap<string, unknown>,
  mounted: ReadonlyMap<string, AppInfo>,
  currentLanguage?: Language,
): Record<string, unknown> {
  const messages = mounted.get(appOf(id))?.manifest?.messages;
  // A catalog may open before any language change has been broadcast.
  const broadcast = (shared.get("desk:language") as { language?: unknown } | undefined)?.language;
  const language = broadcast ?? (messages ? currentLanguage : undefined);
  return {
    type: "desk:init",
    appId: appOf(id),
    ...(id === appOf(id) ? {} : { instance: id }),
    state,
    ...(restored === undefined ? {} : { restored }),
    ...(typeof language === "string" ? { language } : {}),
    ...(messages ? { messages } : {}),
  };
}

/** What window `id` hears after its hello: its init, then what the desk keeps for it (`share`). */
export function greeting(
  id: string,
  state: unknown,
  restored: unknown,
  shared: SharedMessages,
  mounted: ReadonlyMap<string, AppInfo>,
  currentLanguage?: Language,
): unknown[] {
  return [
    initMessage(id, state, restored, shared.all, mounted, currentLanguage),
    ...shared.for(id),
  ];
}
