/**
 * Eris's task panel (ADR 0729): a button over the right rail, floating as the rail's actions do,
 * with how many of her tasks wait for the person (in the warning tone), else how many are at work; a
 * press slides a panel in from the right edge, and the rail, its cards and the button slide left by
 * its width so nothing is under it. The panel lists her tasks (`eris/tasks.ts`, ADR 0728) on a time
 * line (ADR 0769): what waits for the person first, her own approvals and her handed work's alike,
 * then what is at work, then the work she handed to other agents, then the last few that ended. Each
 * task says when it began, what it works with or waits for and how long; it stops by its button, as
 * by "2번 멈춰"; a question is answered in words on the talk line (ADR 0725), so its button only puts
 * the caret there. Both are overlays (`.popover`), the parts the compositor draws above every window
 * and lets hear the pointer. Each group says how many it holds and folds; each task is one line
 * until pressed, then unfolds to how it goes (`task-row.ts`, ADR 0758). Pointing at a task or a step
 * lights its threads on the desk, and a thread pressed there opens here at its step
 * (`task-threads.ts`, ADR 0767). A line of work is one entry (ADR 0779): its first task, and under
 * it the tasks that follow, each marked "next", one that waits its turn as an empty ring; the line
 * is listed where its most pressing task would be. A request she split (ADR 0781) shows its parts
 * under it, "2-1", "2-2", then the sum that waits for them; while any runs, its first task runs too,
 * saying how many parts ended, and its Stop stops them all.
 */

import { linesIn, partLabel, queued } from "../eris/task-lines";
import { type ErisTask, isOpen } from "../eris/tasks";
import type { Picked, ThreadPick } from "../eris/thread-link";
import type { ShellCtx } from "./context";
import { type Child, h, listen, render } from "./dom";
import { icon } from "./icons";
import type { DeskState } from "./state";
import { type Group, groupOf, handedOf, herWork, lineGroupOf } from "./task-detail";
import { handedRow } from "./task-handed";
import { ticking } from "./task-marks";
import { type RowParts, taskRow } from "./task-row";
import { lightFrom, MARK_MS, rowFor } from "./task-threads";
import { underSeat } from "./under-seat";

export { elapsed } from "./task-row";

/** The command that slides the panel in or out. */
export const TASKS_COMMAND = "desk.eris.tasks";
/** The gap between the rail's top and the button. */
const GAP = 8;

const busy = (s: DeskState) =>
  s.helpers.filter((r) => r.state === "queued" || r.state === "running");

export function mountTaskPanel(root: HTMLElement, ctx: ShellCtx): () => void {
  const tr = ctx.tr;
  const dockButton = h("button", {
    class: "icon-button task-dock-button",
    type: "button",
    "data-key": "task-dock",
    "aria-controls": "task-panel",
    onClick: () => toggle(),
  });
  const dock = h("div", { class: "popover task-dock" }, dockButton);
  const panel = h("aside", { class: "popover task-panel", id: "task-panel", hidden: true });
  root.append(dock, panel);

  const toggle = (open = !ctx.store.get().taskPanel) => ctx.store.set({ taskPanel: open });
  /** In from the edge: shown, then moved in; out: moved out, then hidden once it is there. */
  let shown: boolean | undefined;
  let hiding: ReturnType<typeof setTimeout> | undefined;
  const slide = (open: boolean) => {
    if (open === shown) return;
    shown = open;
    clearTimeout(hiding);
    if (open) {
      panel.hidden = false;
      void panel.offsetWidth;
      panel.classList.add("is-open");
      return;
    }
    panel.classList.remove("is-open");
    const view = root.ownerDocument.defaultView;
    const ms =
      Number.parseFloat(view?.getComputedStyle(panel).getPropertyValue("--motion-base") ?? "") || 0;
    hiding = setTimeout(() => {
      if (ctx.store.get().taskPanel) return;
      panel.hidden = true;
      draw();
    }, ms);
  };
  const answer = () =>
    (root.ownerDocument.getElementById("composer-input") as HTMLElement | null)?.focus();
  /** Tasks the person unfolded (each starts as one line), and folded groups. */
  const opened = new Set<number>();
  const folded = new Set<Group>();
  /** Handed tasks the person unfolded (ADR 0763): they start folded. */
  const handedShown = new Set<string>();
  /** What a thread pressed on the desk opened, marked for a moment (ADR 0767). */
  let marked: ThreadPick | undefined;
  let unmark: (() => void) | undefined;
  const parts = (s: DeskState): RowParts => ({
    ctx,
    lang: s.lang,
    tr,
    now: ctx.ticker.now(),
    wall: ctx.wall(),
    helpers: s.helpers,
    unfolded: (t: ErisTask) => opened.has(t.key),
    fold: (key) => {
      if (!opened.delete(key)) opened.add(key);
      draw();
    },
    handedOpen: (id) => handedShown.has(id),
    flipHanded: (id) => {
      if (!handedShown.delete(id)) handedShown.add(id);
      draw();
    },
    answer,
  });

  const TITLES: Record<Group, Parameters<typeof tr>[0]> = {
    waiting: "taskWaitingGroup",
    running: "taskRunningGroup",
    handed: "taskHelpersGroup",
    ended: "taskEndedGroup",
  };
  const group = (id: Group, rows: Child[], count = rows.length): Child[] => {
    if (!rows.length) return [];
    const shut = folded.has(id);
    const title = h(
      "button",
      {
        class: "menu-item pop-title task-group",
        type: "button",
        "data-key": `task-group-${id}`,
        "data-group": id,
        "aria-expanded": String(!shut),
        onClick: () => {
          if (!folded.delete(id)) folded.add(id);
          draw();
        },
      },
      h("span", {}, `${tr(TITLES[id])} · ${count}`),
      icon(shut ? "chevron-down" : "chevron-up", 14),
    );
    // The group's tasks share one stretch of the time line.
    return [title, shut ? null : h("div", { class: "task-group-rows", "data-rows": id }, ...rows)];
  };

  const draw = () => {
    const s = ctx.store.get();
    const open = s.taskPanel;
    const tasks = s.erisTasks;
    const helpers = busy(s);
    // A line of work is one entry, by its first task (ADR 0779).
    const lines = linesIn(tasks);
    const by = (id: Group) =>
      lines.filter((l) => lineGroupOf(l, s.helpers) === id).flatMap((l) => l[0] ?? []);
    // The handed work of a task listed here is under that task, with what follows it; the rest
    // has rows of its own.
    const listed = new Set(tasks.flatMap((t) => handedOf(t, s.helpers)).map((r) => r.id));
    const loose = helpers.filter((r) => !listed.has(r.id));
    const { waiting, working } = herWork(tasks, s.helpers);
    root.dataset.taskPanel = open ? "open" : "closed";
    // The button sits over the rail, in its column; a hidden rail hides it too.
    const rail = root.querySelector<HTMLElement>(":scope > .rail");
    dock.hidden = !rail || rail.hidden;
    if (rail && !rail.hidden) {
      const top = rail.offsetTop - rail.offsetHeight / 2 - GAP - dock.offsetHeight;
      dock.style.setProperty("top", `${Math.max(GAP, top)}px`);
    }
    const label = open ? tr("taskPanelClose") : tr("taskPanelOpen");
    dockButton.setAttribute("aria-label", label);
    dockButton.setAttribute("title", label);
    dockButton.setAttribute("aria-expanded", String(open));
    dockButton.classList.toggle("is-open", open);
    if (waiting) dockButton.dataset.tone = "warning";
    else delete dockButton.dataset.tone;
    // What waits for the person is what the button counts while there is any.
    const count = waiting || working;
    render(dockButton, () => [
      icon("tasks", 20),
      count > 0
        ? h(
            "span",
            { class: "badge task-dock-count", "data-tone": waiting ? "warning" : null },
            String(count),
          )
        : null,
    ]);
    panel.setAttribute("aria-label", tr("taskPanel"));
    slide(open);
    // Put away, it holds nothing: what it lists is drawn as it comes out.
    if (panel.hidden) return render(panel, () => []);
    const p = parts(s);
    const own = (t: ErisTask, id: Group) => (id === "ended" ? id : groupOf(t, s.helpers));
    const row = (id: Group) => (t: ErisTask) => {
      const next = lines.find((l) => l[0]?.key === t.key)?.slice(1) ?? [];
      const parts = next.filter((f) => f.part);
      // A request she split runs while any of its line does (ADR 0781).
      const going = parts.length > 0 && !isOpen(t) && next.some(isOpen);
      const first: ErisTask = going ? { ...t, state: "running" } : t;
      const split = t.parts
        ? { count: t.parts, ended: parts.filter((f) => !isOpen(f)).length }
        : undefined;
      const head = taskRow(p, first, own(first, id), undefined, split);
      // The tasks that follow stay on the time line, under the first.
      const after = (f: ErisTask) =>
        taskRow(p, f, own(f, id), {
          queued: queued(f, tasks),
          ...(f.part ? { part: partLabel(f) } : {}),
          ...(f.sums ? { sums: true } : {}),
        });
      return [head, ...next.map(after)];
    };
    const handed = by("handed").reverse().map(row("handed"));
    const rows = [
      ...group("waiting", by("waiting").map(row("waiting"))),
      ...group("running", by("running").map(row("running"))),
      ...group(
        "handed",
        loose.length
          ? [
              ...handed,
              h("ul", { class: "task-steps task-loose" }, ...loose.map((r) => handedRow(p, r))),
            ]
          : handed,
        handed.length + loose.length,
      ),
      ...group("ended", by("ended").reverse().map(row("ended"))),
    ];
    // Drawn again each second while something runs: the list keeps where the person scrolled to.
    const scrolled = panel.querySelector(".task-panel-body")?.scrollTop ?? 0;
    render(panel, () => [
      h(
        "div",
        { class: "task-panel-head" },
        h("span", { class: "task-panel-title" }, tr("taskPanel")),
        h(
          "span",
          { class: "pop-muted task-panel-count" },
          waiting
            ? h("span", { class: "task-panel-waiting" }, tr("taskHeadWaiting", { n: waiting }))
            : null,
          waiting && working ? " · " : null,
          working ? tr("taskCount", { n: working }) : null,
        ),
        h(
          "button",
          {
            class: "icon-button task-panel-close",
            type: "button",
            "data-key": "task-panel-close",
            "aria-label": tr("taskPanelClose"),
            onClick: () => {
              toggle(false);
              dockButton.focus();
            },
          },
          icon("close", 16),
        ),
      ),
      h(
        "div",
        { class: "task-panel-body" },
        ...(rows.length ? rows : [h("p", { class: "task-empty" }, tr("taskEmpty"))]),
      ),
      h("div", { class: "task-panel-foot" }, tr("taskVoiceHint")),
    ]);
    const body = panel.querySelector(".task-panel-body");
    if (body && scrolled) body.scrollTop = scrolled;
    if (marked) rowFor(panel, marked)?.setAttribute("data-picked", "true");
  };
  /** Open the panel at what a thread pressed on the desk names: its task, group and row unfold. */
  const open = (pick: Picked) => {
    const s = ctx.store.get();
    const t = s.erisTasks.find((x) => x.key === pick.task);
    if (t) opened.add(t.key);
    folded.delete(t ? groupOf(t, s.helpers) : "handed");
    if (pick.helper) handedShown.add(pick.helper);
    marked = pick;
    unmark?.();
    unmark = ctx.ticker.after(MARK_MS, () => {
      marked = undefined;
      unmark = undefined;
      draw();
    });
    draw();
    rowFor(panel, pick)?.scrollIntoView?.({ block: "nearest" });
  };

  draw();
  // The rail grows as its tiles arrive, and with the theme's sizes: the button keeps its place
  // over it. What the rail draws is heard at once, so no frame shows the button where it was.
  const railNow = root.querySelector<HTMLElement>(":scope > .rail");
  const watchers =
    railNow && typeof ResizeObserver === "function"
      ? [new MutationObserver(() => draw()), new ResizeObserver(() => draw())]
      : [];
  const [drawn, sized] = watchers;
  if (railNow) {
    drawn?.observe(railNow, { childList: true, subtree: true });
    sized?.observe(railNow);
  }
  // Its times move once a second while it is out and something runs or waits.
  const tick = setInterval(() => {
    const s = ctx.store.get();
    if (s.taskPanel && s.erisTasks.some((t) => ticking(t, handedOf(t, s.helpers)))) draw();
  }, 1000);
  const offCommand =
    ctx.runtime.commands?.define(TASKS_COMMAND, {
      title: () => tr("taskPanelOpen"),
      owner: "desk",
      keywords: ["eris", "tasks", "작업", "에리스"],
      run: () => toggle(),
    }) ?? (() => {});
  const offs = [
    ctx.store.watch(
      (s) => [s.erisTasks, s.helpers, s.taskPanel, s.lang, s.popover, s.localSteps],
      draw,
    ),
    ctx.store.watch(
      (s) => s.erisThreadPicked,
      (pick) => {
        if (pick) open(pick);
      },
    ),
    lightFrom(panel, ctx),
    underSeat(panel, "tasks"),
    listen(root.ownerDocument.defaultView ?? window, "resize", draw),
    listen(panel, "keydown", (e) => {
      if ((e as KeyboardEvent).key !== "Escape") return;
      e.preventDefault();
      toggle(false);
      dockButton.focus();
    }),
  ];
  return () => {
    clearInterval(tick);
    clearTimeout(hiding);
    unmark?.();
    for (const watcher of watchers) watcher.disconnect();
    offCommand();
    for (const off of offs) off();
    delete root.dataset.taskPanel;
    dock.remove();
    panel.remove();
  };
}
