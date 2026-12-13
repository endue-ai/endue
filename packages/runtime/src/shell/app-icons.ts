/**
 * A window's icon (ADR 0273): the one its title bar shows and the canvas map draws in it, which the
 * compositor draws itself from the path data the page reports (`view-icons.ts`). A built-in app's
 * surface shows the app's own; an app not named here, the box. The shell's own views keep
 * theirs: the samples', the launcher's, the agent screens' and the drawer's files'.
 */
import {
  ENDUE_AGENT_VIEW,
  ENDUE_SPACE_VIEW,
  NEW_SPACE_VIEW,
  SPACE_DIRECTORY_VIEW,
} from "../system/endue-ids";
import { isLocalAgent, LOCAL_VIEW } from "../system/local-ids";
import type { IconName } from "./icons";

const APP_ICONS: Record<string, IconName> = {
  "endue.agents": "brain",
  "endue.android-emulator": "monitor",
  "endue.api-studio": "braces",
  "endue.archives": "archive",
  "endue.astronomy": "moon",
  "endue.browser": "globe",
  "endue.calendar": "calendar",
  "endue.chat": "chat",
  "endue.computer": "monitor",
  "endue.data": "bars",
  "endue.database": "database",
  "endue.docker": "layers",
  "endue.docker-studio": "layers",
  "endue.docs": "file",
  "endue.eris": "sparkle",
  "endue.explorer": "folder",
  "endue.git": "branch",
  "endue.git-studio": "branch",
  "endue.image-studio": "image",
  "endue.images": "image",
  "desk.inspector": "eye",
  "endue.knowledge": "link",
  "endue.local-agents": "user",
  "endue.local-models": "brain",
  "endue.mail": "mail",
  "endue.memory": "bulb",
  "endue.network": "network",
  "endue.notes": "note",
  "endue.player": "play",
  "endue.ports": "target",
  "endue.projects": "grid",
  "endue.reader": "book",
  "endue.routines": "clock",
  "endue.screens": "cast",
  "endue.sheets": "table",
  "endue.shortcuts": "device",
  "endue.sidebar": "panel",
  "endue.slides": "slides",
  "endue.social-studio": "chat",
  "endue.system": "monitor",
  "endue.system-map": "branch",
  "endue.terminal": "terminal",
  "endue.toolbar": "list",
  "endue.traffic": "globe",
  "endue.usage": "bars",
  "endue.web": "compass",
};

/** App `id`'s icon: its own when it is built in, else the box. */
export function appIcon(id: string): IconName {
  return APP_ICONS[id] ?? "box";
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
