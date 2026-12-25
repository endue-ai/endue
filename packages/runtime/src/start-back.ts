/**
 * Going back after a bad update (ADR 0912): when a market app's new version has failed to start
 * three desk starts in a row (the quarantine, ADR 0061), the desk asks the core for the version that
 * update replaced (`app.go_back`). When one is kept, the app goes back to it, its quarantine lets
 * go, and a notice says which version it went back to and which one failed. When none is kept (or
 * it is official, or its market withdrew it), nothing changes and the quarantine notice follows.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import { moduleText } from "./i18n/messages";
import type { NoticeInput } from "./notify";
import * as catalogs from "./policies/catalogs";

const text = moduleText("policies", catalogs);
const SCOPE = { permission: "app:manage" } as const;

export interface BackDeps {
  bridge: Pick<BridgeClient, "call">;
  language(): Language;
  notify(input: NoticeInput): void;
  /** Let the quarantine of `app` go: the version it held off is gone. */
  release(app: string): Promise<void>;
}

/** Go back from the version of `app` that failed, named `name`: true once it did and said so. */
export async function goBack(app: string, name: string, deps: BackDeps): Promise<boolean> {
  let back: { from: string; to: string };
  try {
    back = await deps.bridge.call("app.go_back", { app, scope: SCOPE });
  } catch {
    return false;
  }
  await deps.release(app).catch(() => {});
  deps.notify(wentBack(name, back, deps.language()));
  return true;
}

/** The notice that `name` went back from `from` to `to`. */
export function wentBack(
  name: string,
  { from, to }: { from: string; to: string },
  language: Language,
): NoticeInput {
  return {
    caller: "desk",
    title: text(language, "appWentBack", { app: name, to }),
    body: text(language, "appWentBackBody", { from }),
    level: "warning",
  };
}
