/**
 * The shell's commands, in the runtime's one registry (ADR 0017): keys, the composer and apps
 * all run these ids. Pane commands belong to desk.display; desktops, views, profiles, agents and
 * Eris's settings to desk.shell. Profiles and agents come and go, so their commands follow them.
 */
import type { AgentSpec, CommandHandler, CommandInfo, CommandSpec } from "../commands";
import { TABS_BY_NUMBER } from "../core/window-keys";
import { defineDesktopCommands, defineNumbered } from "../desktops/commands";
import { herVoices } from "../eris/her-voice";
import { defineVoiceEndings } from "../eris/voice-endings";
import { selectAgent, spaceAgents } from "../system/agents";
import { desktopsOf } from "./actions";
import type { ShellCtx } from "./context";
import type { CopyKey } from "./copy";
import { defineWindowCommands } from "./window-commands";
import {
  closeTab,
  closeWindowInUse,
  newFocusedWindow,
  newTab,
  openView,
  showTabAt,
  stepTab,
} from "./windows";

const VIEWS: [string, CopyKey, string[]][] = [
  ["calendar", "surfaceCalendar", ["calendar", "캘린더", "일정"]],
  ["tomorrow", "surfaceTomorrow", ["tomorrow", "내일"]],
  ["notes", "surfaceNotes", ["notes", "memo", "메모"]],
];

/** A command id segment from a profile id or an agent slug (`my_desk.v2` → `my-desk-v2`). */
export const segment = (id: string) => id.toLowerCase().replace(/[^a-z0-9-]+/g, "-");

/** Close popovers, dialogs and the composer: what desk.keys.quit means in the shell. */
export function dismiss(ctx: ShellCtx): void {
  ctx.store.set((s) => ({
    popover: null,
    dialog: null,
    composer: s.composer.open ? { open: false, text: "", selected: 0 } : s.composer,
  }));
}

export function defineCommands(ctx: ShellCtx): () => void {
  const { commands, settings } = ctx.runtime;
  const fixed: Array<() => void> = [];
  const define = (
    id: string,
    owner: string,
    title: CommandSpec["title"],
    keywords: string[],
    run: CommandHandler,
    into = fixed,
    agent?: AgentSpec,
  ) => {
    const off = commands.define(id, {
      title,
      keywords,
      owner,
      run: agent
        ? run
        : async (args, from) => {
            await run(args, from);
          },
      ...(agent ? { agent } : {}),
    });
    into.push(off);
    return off;
  };
  const shell = (
    id: string,
    title: CommandSpec["title"],
    keywords: string[],
    run: CommandHandler,
    into = fixed,
    agent?: AgentSpec,
  ) => define(`desk.shell.${id}`, "desk.shell", title, keywords, run, into, agent);
  const display = (
    id: string,
    title: CommandSpec["title"],
    keywords: string[],
    run: () => unknown,
  ) => define(`desk.display.${id}`, "desk.display", title, keywords, run);

  display(
    "new-surface",
    () => ctx.tr("cmdNewSurface"),
    ["new", "window", "surface", "새", "표면", "창"],
    () => newFocusedWindow(ctx),
  );
  // Tabs (ADR 0270): another window of the app the focused window shows, in that window.
  display(
    "new-tab",
    () => ctx.tr("cmdNewTab"),
    ["new", "tab", "새", "탭"],
    () => newTab(ctx),
  );
  display(
    "close-tab",
    () => ctx.tr("cmdCloseTab"),
    ["close", "tab", "닫기", "탭"],
    () => closeTab(ctx),
  );
  display(
    "next-tab",
    () => ctx.tr("cmdNextTab"),
    ["next", "tab", "다음", "탭"],
    () => stepTab(ctx, 1),
  );
  display(
    "previous-tab",
    () => ctx.tr("cmdPreviousTab"),
    ["previous", "tab", "이전", "탭"],
    () => stepTab(ctx, -1),
  );
  // A window's tab by its place (⌘1…⌘8, ⌘9 the last) and closing the whole window (ADR 0777).
  for (let n = 1; n <= TABS_BY_NUMBER; n++) {
    display(
      `tab-${n}`,
      () => ctx.tr("cmdTabN", { n }),
      ["tab", `${n}`, "탭", "go", "이동"],
      () => showTabAt(ctx, n),
    );
  }
  display(
    "last-tab",
    () => ctx.tr("cmdLastTab"),
    ["last", "tab", "마지막", "탭"],
    () => showTabAt(ctx, 0),
  );
  display(
    "close-window",
    () => ctx.tr("cmdCloseWindow"),
    ["close", "window", "닫기", "창"],
    () => closeWindowInUse(ctx),
  );
  // Maximize, the eight snaps, and moving and resizing by a step (ADR 0128, ADR 0153).
  defineWindowCommands(ctx, display);
  // Desktops (ADR 0117): new, next, rename, remove, reorder, the overview, moving a window across.
  fixed.push(
    defineDesktopCommands(ctx, (id, title, words, run, agent) =>
      shell(id, title, words, run, [], agent),
    ),
  );
  for (const [id, key, words] of VIEWS) {
    const name = ctx.tr(key);
    shell(
      `open-${id}`,
      () => ctx.tr("cmdOpen", { x: ctx.tr(key) }),
      [...words, name],
      () => openView(ctx, id),
    );
  }
  for (const soul of ["wisp", "solemn"] as const) {
    shell(
      `soul-${soul}`,
      () => ctx.tr("cmdSoul", { x: soul }),
      [soul, "soul", "소울", "설정"],
      () => settings.set("desk.shell.soul", soul),
    );
  }
  for (const density of ["airy", "balanced", "dense"] as const) {
    shell(
      `density-${density}`,
      () => ctx.tr("cmdDensity", { x: density }),
      [density, "density", "mesh", "밀도", "설정"],
      () => settings.set("desk.shell.density", density),
    );
  }

  // Profiles, agents and the first nine desktops: defined again whenever the lists change.
  const dynamic: Array<() => void> = [];
  const redefine = () => {
    for (const off of dynamic.splice(0)) off();
    dynamic.push(
      ...defineNumbered(ctx, (id, title, words, run) => shell(id, title, words, run, [])),
    );
    const s = ctx.store.get();
    for (const m of s.modes) {
      if (m.manifest.id === "base") continue;
      const id = m.manifest.id;
      shell(
        `profile-${segment(id)}`,
        ctx.tr("cmdMode", { x: m.manifest.name }),
        [m.manifest.name, id],
        () => commands.run("desk.profiles.switch", { id }),
        dynamic,
      );
    }
    for (const a of spaceAgents(s)) {
      shell(
        `agent-${segment(a.slug)}`,
        ctx.tr("cmdAgent", { x: a.name }),
        [a.name, a.slug],
        () => selectAgent(ctx, a.id),
        dynamic,
      );
    }
  };
  redefine();
  // How her spoken answers ended, for "why did you stop?" (ADR 0906).
  fixed.push(
    defineVoiceEndings(
      commands,
      () => herVoices(ctx).endings(),
      () => ctx.tr("cmdVoiceEndings"),
    ),
  );
  const off = ctx.store.watch(
    (s) => [
      s.modes.map((m) => [m.manifest.id, m.manifest.name]),
      spaceAgents(s).map((a) => a.id),
      desktopsOf(s).slice(0, 9),
      s.lang,
    ],
    redefine,
  );
  return () => {
    off();
    for (const undo of [...fixed, ...dynamic]) undo();
  };
}

/** Commands whose keyword starts with, then contains, the query; else whose title has it. At most six. */
export function match(list: CommandInfo[], query: string): CommandInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const score = (c: CommandInfo) => {
    const words = c.keywords.map((k) => k.toLowerCase());
    if (words.some((w) => w.startsWith(q))) return 2;
    if (words.some((w) => w.includes(q)) || c.title.toLowerCase().includes(q)) return 1;
    return 0;
  };
  return list
    .map((c, i) => ({ c, i, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, 6)
    .map((x) => x.c);
}
