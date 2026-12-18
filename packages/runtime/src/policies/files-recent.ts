// desk.files.recent-here: the files the calling app opened lately, newest first, so its window with
// no file open can offer them (ADR 0809). The desk keeps one list for every app (desk.files.recent);
// an app sees only its own part of it, and an agent sees none here.
import type { Language } from "@endue-ai/bridge";
import { baseName } from "../buffers";
import type { Commands } from "../commands";
import { moduleText } from "../i18n/messages";
import * as catalogs from "./catalogs";
import type { RecentFile } from "./files";

const text = moduleText("policies", catalogs);

/** How many files a window with no file offers. */
export const RECENT_HERE = 8;

/** One file on offer: its path, its name, and the folder it is in. */
export interface FileHere {
  path: string;
  name: string;
  folder: string;
}

/** The folder a path is in, as written (`~/Documents` for `~/Documents/a.docx`). */
export const folderOf = (path: string): string => {
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return cut > 0 ? path.slice(0, cut) : path;
};

/** The calling app's recent files, at most RECENT_HERE; none for an agent or no caller. */
export function recentHere(recent: readonly RecentFile[], caller: string | undefined): FileHere[] {
  if (!caller || caller.startsWith("agent:") || caller === "desk") return [];
  return recent
    .filter((file) => file.app === caller)
    .slice(0, RECENT_HERE)
    .map(({ path }) => ({ path, name: baseName(path), folder: folderOf(path) }));
}

export function defineRecentHere(
  commands: Commands,
  recent: () => readonly RecentFile[],
  language: () => Language,
) {
  return commands.define("desk.files.recent-here", {
    title: () => text(language(), "filesRecentHere"),
    owner: "desk.files",
    run: (_args, { caller }) => ({ files: recentHere(recent(), caller) }),
  });
}
