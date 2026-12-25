/**
 * Settings › Apps' Eris's tools (ADR 0840): the apps Eris works with and the desk's own settings
 * pages. The launcher has no tile for them (ADR 0829), so they open from here, each by the name its
 * window carries in the desk's language, as the launcher's tile would open it (`desk.apps.open`).
 */
import type { AppInfo, Language } from "@endue-ai/bridge";
import { windowTitle } from "../app-title-messages";
import { failureLine } from "../failure";
import { type KeyOf, moduleText } from "../i18n/messages";
import type { Platform } from "../input";
import { h } from "../shell/dom";
import * as catalogs from "./catalogs";

const text = moduleText("settingsUi", catalogs);
type Copy = KeyOf<keyof typeof catalogs.en, "settingsUi.erisTools">;
/** A tool's line: `settingsUi.erisTools.<line>` says what it is for. */
type Line = Extract<
  Copy,
  "computer" | "system" | "shortcuts" | "memory" | "routines" | "usage" | "macWindows" | "inspector"
>;

/**
 * The launcher's `TYPED` apps (apps/launcher/ui/model.js) that open no file of their own, each with
 * its line's catalog key. A test reads both lists, so neither changes without the other.
 */
export const ERIS_TOOLS: Readonly<Record<string, Line>> = {
  "endue.computer": "computer",
  "endue.system": "system",
  "endue.shortcuts": "shortcuts",
  "endue.memory": "memory",
  "endue.routines": "routines",
  "endue.usage": "usage",
  "endue.mac-windows": "macWindows",
  "desk.inspector": "inspector",
};
/** The tools that work on macOS only; the others' pages say what works on this OS. */
const MAC_ONLY = new Set(["endue.mac-windows"]);

export interface ErisTool {
  id: string;
  /** The name its window carries in the desk's language. */
  name: string;
  /** What it is for, in the desk's language, and its catalog key. */
  line: string;
  key: Line;
  info: AppInfo;
}

/** The installed tools this OS runs, in name order in the desk's language. */
export function erisTools(
  apps: readonly AppInfo[],
  language: Language,
  platform: Platform,
): ErisTool[] {
  return apps
    .flatMap((info) => {
      const key = Object.hasOwn(ERIS_TOOLS, info.id) ? ERIS_TOOLS[info.id] : undefined;
      if (!key || (platform !== "mac" && MAC_ONLY.has(info.id))) return [];
      const line = text(language, `erisTools.${key}`);
      return [{ id: info.id, name: windowTitle(info), line, key, info }];
    })
    .sort((a, b) => a.name.localeCompare(b.name, language));
}

/** Whether a tool's name, id or line holds every word typed. */
export function toolMatches(tool: ErisTool, words: readonly string[]): boolean {
  const said = `${tool.name} ${tool.id} ${tool.line}`.toLowerCase();
  return words.every((word) => said.includes(word));
}

/** The words the window's search finds Settings › Apps by while the group shows: its title and
 * hint, and each tool's name, id and line, in every language. */
export function erisToolsWords(
  apps: readonly AppInfo[],
  platform: Platform,
  languages: readonly Language[],
): string {
  const tools = erisTools(apps, "en", platform);
  if (tools.length === 0) return "";
  const said = (key: Copy) => languages.map((lang) => text(lang, `erisTools.${key}`));
  return [
    ...said("title"),
    ...said("hint"),
    ...tools.flatMap((tool) => [tool.name, tool.id, ...said(tool.key)]),
  ].join(" ");
}

export interface ErisToolsDeps {
  apps: readonly AppInfo[];
  language: Language;
  platform: Platform;
  /** Open a tool: close Settings and run `desk.apps.open`. */
  open: (app: string) => void;
  /** The tools to draw, when the window's search narrowed them; all installed ones otherwise. */
  shown?: readonly ErisTool[];
}

/** One tool: its line, whether it is off (it still opens), and Open or why it cannot. */
function row(tool: ErisTool, { language, open }: ErisToolsDeps): HTMLElement {
  const { status, enabled, error } = tool.info;
  const failed = status === "failed";
  return h(
    "div",
    { class: "settings-row", "data-tool": tool.id },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, tool.name),
      h("p", {}, tool.line),
      enabled || failed ? null : h("p", {}, text(language, "erisTools.off")),
    ),
    failed
      ? failureLine({ text: text(language, "erisTools.failed"), error: error?.trim() || undefined })
      : h(
          "button",
          {
            type: "button",
            class: "btn btn-xs btn-outline",
            "data-key": `settings-open-tool-${tool.id}`,
            "aria-label": text(language, "erisTools.openNamed", { name: tool.name }),
            onClick: () => open(tool.id),
          },
          text(language, "erisTools.open"),
        ),
  );
}

/** The group, first in Settings › Apps; null with none of the tools to show. */
export function erisToolsGroup(deps: ErisToolsDeps): HTMLElement | null {
  const tools = deps.shown ?? erisTools(deps.apps, deps.language, deps.platform);
  if (tools.length === 0) return null;
  return h(
    "section",
    { class: "settings-group", "data-group": "eris-tools" },
    h("h3", {}, text(deps.language, "erisTools.title")),
    h(
      "div",
      { class: "settings-group-rows" },
      tools.map((tool) => row(tool, deps)),
    ),
    h("p", { class: "settings-footnote" }, text(deps.language, "erisTools.hint")),
  );
}
