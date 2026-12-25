/**
 * Views: what a tab can show. Each has a title for the title bar and a body that may keep itself
 * up to date (the agent screen follows its A2A card and tasks; the shortcut list follows the keymap).
 * The calendar, tomorrow and notes samples are universal views with inline data (ADR 0103).
 */
import { type AppFace, type AppMarkSize, appMark } from "@endue-ai/ui";
import type { SurfacePlacement } from "../modes/types";
import { faceOfApp, viewIcon } from "../shell/app-icons";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import type { DeskState } from "../shell/state";
import {
  ENDUE_AGENT_VIEW,
  ENDUE_SPACE_VIEW,
  enduePresence,
  NEW_SPACE_VIEW,
  SPACE_DIRECTORY_VIEW,
} from "../system/endue-ids";
import { isLocalAgent, LOCAL_VIEW, localName } from "../system/local-ids";
import { endueAgentBody } from "./endue/agent";
import { endueText } from "./endue/copy";
import { presenceText } from "./endue/model";
import { newSpaceBody } from "./endue/new-space";
import { spaceDirectory } from "./endue/space-directory";
import { localAgentBody } from "./local-agent/screen";
import { agentBody } from "./samples/agent";
import { calendarView } from "./samples/calendar";
import { keysBody } from "./samples/keys";
import { launcherBody } from "./samples/launcher";
import { notesBody } from "./samples/notes";
import { tomorrowView } from "./samples/tomorrow";
import { universalBody } from "./samples/universal";
import { spaceWorkspace } from "./space-documents/workspace";
import { shownTab } from "./tree";

/** Where a view is shown: its surface and tab. */
export interface Where {
  surface: string;
  tab: string;
}

export interface Mounted {
  el: HTMLElement;
  off?: () => void;
}

export interface View {
  icon: string;
  /** An app's face, for its mark in place of the icon where there is room for a tile (ADR 0944). */
  face?: AppFace;
  title: string;
  sub: string;
  byEris: boolean;
  mount(where: Where, parent?: HTMLElement): Mounted;
}

const still = (el: HTMLElement): Mounted => ({ el });

/**
 * The view a tab shows. A tab named after its surface whose app the runtime handed over shows
 * that app's surface, so a profile that places `endue.calendar` gets the app, not a sample.
 */
export function resolveView(
  s: DeskState,
  p: Pick<SurfacePlacement, "id" | "app">,
  view: string,
): string {
  if (view === p.id && s.adopted.some((a) => a.id === p.app)) return `app:${p.app}`;
  return view;
}

/** What leads a view's name: its app's mark, or the icon of one of the shell's own (`size` px). */
export const leadOf = (view: View, mark: AppMarkSize, size: number): Element =>
  view.face ? appMark(view.face, mark) : icon(view.icon, size);

/** The view the title bar names: the one the tab shown shows (an app's surface when it holds one). */
export function activeView(ctx: Pick<ShellCtx, "store">, p: SurfacePlacement): string {
  return resolveView(ctx.store.get(), p, shownTab(p).view);
}

export function viewOf(ctx: ShellCtx, view: string): View {
  const s = ctx.store.get();
  if (view.startsWith("app:")) {
    const id = view.slice("app:".length);
    const adopted = s.adopted.find((a) => a.id === id);
    const name = adopted?.title ?? id;
    return {
      icon: viewIcon(view),
      face: faceOfApp(id, name),
      title: name,
      sub: "",
      byEris: false,
      mount: (_, parent) =>
        still(
          ctx.windows.has(id)
            ? ctx.windows.body(id, parent)
            : h("p", { class: "app-off" }, ctx.tr("appOff", { name })),
        ),
    };
  }
  switch (view) {
    case SPACE_DIRECTORY_VIEW:
      return {
        icon: viewIcon(view),
        title: endueText(s.lang, "dirTitle"),
        sub: "",
        byEris: false,
        mount: () => spaceDirectory(ctx),
      };
    case NEW_SPACE_VIEW:
      return {
        icon: viewIcon(view),
        title: endueText(s.lang, "newSpace"),
        sub: "",
        byEris: false,
        mount: (where) => newSpaceBody(ctx, where),
      };
    case "calendar":
      return {
        icon: viewIcon(view),
        title: ctx.tr("surfaceCalendar"),
        sub: ctx.tr("thisWeek"),
        byEris: false,
        mount: () => still(universalBody(ctx, calendarView(ctx.wall(), ctx.tr("overlap")))),
      };
    case "tomorrow":
      return {
        icon: viewIcon(view),
        title: ctx.tr("surfaceTomorrow"),
        sub: ctx.tr("forTomorrow"),
        byEris: true,
        mount: () => still(universalBody(ctx, tomorrowView(s.lang))),
      };
    case "notes":
      return {
        icon: viewIcon(view),
        title: ctx.tr("surfaceNotes"),
        sub: ctx.tr("notesHint"),
        byEris: false,
        mount: () => still(notesBody(ctx)),
      };
    case "launcher":
      return {
        icon: viewIcon(view),
        title: ctx.tr("launcherTitle"),
        sub: ctx.tr("launcherHint"),
        byEris: false,
        mount: (where) => launcherBody(ctx, where),
      };
    case "keys":
      return {
        icon: viewIcon(view),
        title: ctx.tr("keysTitle"),
        sub: ctx.tr("keysHint"),
        byEris: false,
        mount: () => keysBody(ctx),
      };
  }
  if (view.startsWith(LOCAL_VIEW) && isLocalAgent(view.slice(LOCAL_VIEW.length))) {
    const id = view.slice(LOCAL_VIEW.length) as Parameters<typeof localAgentBody>[1];
    const running = s.localRuns.find((r) => r.agent === id && r.state === "running");
    return {
      icon: viewIcon(view),
      title: ctx.tr("agentScreen", { name: localName(s.localAgents, id) }),
      sub: running?.prompt ?? "",
      byEris: running ? s.erisRuns.includes(running.runId) : false,
      mount: () => localAgentBody(ctx, id),
    };
  }
  if (view.startsWith(ENDUE_AGENT_VIEW)) {
    const id = view.slice(ENDUE_AGENT_VIEW.length);
    const agent = s.endue.agents.find((a) => a.id === id);
    return {
      icon: viewIcon(view),
      title: agent?.name || endueText(s.lang, "badge"),
      sub: agent ? presenceText(s.lang, enduePresence(agent, s.endue.conversations)) : "",
      byEris: false,
      mount: () => endueAgentBody(ctx, id),
    };
  }
  if (view.startsWith(ENDUE_SPACE_VIEW)) {
    const id = view.slice(ENDUE_SPACE_VIEW.length);
    const space = s.endue.spaces.find((sp) => sp.id === id);
    return {
      icon: viewIcon(view),
      title: space?.name || endueText(s.lang, "spaceBadge"),
      sub: space?.goal ?? "",
      byEris: false,
      mount: () => spaceWorkspace(ctx, id),
    };
  }
  if (view.startsWith("agent:")) {
    const id = view.slice(6);
    const name = s.agents.find((a) => a.id === id)?.name ?? id;
    const goal = s.tasks.find((t) => t.targetAgentId === id && t.status === "working")?.goal ?? "";
    return {
      icon: viewIcon(view),
      title: ctx.tr("agentScreen", { name }),
      sub: goal,
      byEris: false,
      mount: () => agentBody(ctx, id),
    };
  }
  const name = view.replace(/^(file|recent):/, "");
  const item = s.drawer.find((d) => d.id === name);
  return {
    icon: viewIcon(view),
    title: item?.name ?? name.replace(/^recent-/, ""),
    sub: view.startsWith("recent:") ? ctx.tr("recent") : ctx.tr("file"),
    byEris: view.startsWith("recent:"),
    mount: () => still(h("div", { class: "list-body" }, h("p", { class: "list-row" }, name))),
  };
}
