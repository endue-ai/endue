// The apps the talk line finds: each goes by the title its window has in the desk's language
// (터미널, 메모), the name people see on the desk, and is found by its English name and id too, on
// a desk in any language. The manifest's name alone left a desk in Korean with no way to open
// Terminal by typing 터미널: the first row was Close terminal.
import type { AppInfo } from "@endue-ai/bridge";
import { windowTitle } from "../app-title-messages";
import { runGesture } from "../gesture";
import { appIcon } from "./app-icons";
import type { ShellCtx } from "./context";
import type { Found } from "./talk-find";

/** App `info`'s row: Enter opens it. */
export const appFound = (ctx: Pick<ShellCtx, "runtime" | "tr">, info: AppInfo): Found => ({
  key: `app:${info.id}`,
  kind: "app",
  title: windowTitle(info),
  detail: ctx.tr("findApp"),
  icon: appIcon(info.id),
  app: info.id,
  does: ctx.tr("findOpen"),
  run: () => runGesture(ctx.runtime, "desk.apps.open", { app: info.id }),
});

/** What else finds app `info` besides its title: its id and its English name. */
export const appWords = (info: AppInfo): string[] => [info.id, info.manifest?.name ?? ""];

/** The name app `id` goes by on this desk, from `apps`; the id itself when it is not there. */
export const appName = (apps: AppInfo[], id: string | undefined): string => {
  const info = apps.find((a) => a.id === id);
  return info ? windowTitle(info) : (id ?? "");
};
