/**
 * A window's icon (ADR 0273): the one its title bar shows and the canvas map draws in it, which the
 * compositor draws itself from the path data the page reports (`view-icons.ts`). An app's surface
 * shows the icon the app names in its manifest; an app that names none, the box. The shell's own
 * views keep theirs: the samples', the launcher's, the agent screens' and the drawer's files'.
 */
import type { AppInfo } from "@endue-ai/bridge";
import { hasIcon } from "@endue-ai/ui";
import {
  ENDUE_AGENT_VIEW,
  ENDUE_SPACE_VIEW,
  NEW_SPACE_VIEW,
  SPACE_DIRECTORY_VIEW,
} from "../system/endue-ids";
import { isLocalAgent, LOCAL_VIEW } from "../system/local-ids";
import type { IconName } from "./icons";

/** The installed apps as the runtime lists them: empty until the desk says where they are. */
let listed: () => readonly AppInfo[] = () => [];

/** Read the apps' icons from `apps` from now on: the runtime's list of the installed apps. */
export function appIconsFrom(apps: () => readonly AppInfo[]): void {
  listed = apps;
}

/**
 * App `id`'s icon: the one its manifest names (`icon`), when the desk's set holds it. An app that
 * names none, names one the set lacks, or is not installed gets the box.
 */
export function appIcon(id: string): IconName {
  const name = listed().find((app) => app.id === id)?.manifest?.icon;
  return name && hasIcon(name) ? name : "box";
}

const OWN: Record<string, IconName> = {
  [SPACE_DIRECTORY_VIEW]: "target",
  [NEW_SPACE_VIEW]: "target",
  calendar: "calendar",
  tomorrow: "list",
  notes: "note",
  launcher: "plus",
  keys: "settings",
};

/** The icon of `view`, as a pane resolves it (`app:<id>` for an app's surface). */
export function viewIcon(view: string): IconName {
  if (view.startsWith("app:")) return appIcon(view.slice("app:".length));
  const own = OWN[view];
  if (own) return own;
  if (view.startsWith(LOCAL_VIEW) && isLocalAgent(view.slice(LOCAL_VIEW.length))) return "user";
  if (view.startsWith(ENDUE_AGENT_VIEW) || view.startsWith("agent:")) return "user";
  if (view.startsWith(ENDUE_SPACE_VIEW)) return "target";
  return view.startsWith("recent:") ? "sparkle" : "file";
}
