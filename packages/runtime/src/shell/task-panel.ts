/**
 * Eris's task panel (ADR 0729): a button over the right rail, floating as the rail's actions do,
 * with how many of her tasks are at work; a press slides a panel in from the right edge, and the
 * rail, its cards and the button slide left by its width so nothing is under it. The panel lists
 * her tasks (`eris/tasks.ts`, ADR 0728): what waits for the person first, then what is at work, then
 * the work she handed to other agents, then the last few that ended. Each running task says what it
 * works with and for how long, and stops by its button, as by "2번 멈춰"; a question is answered in
 * words on the talk line (ADR 0725), so its button only puts the caret there. Both are overlays
 * (`.popover`), the parts the compositor draws above every window and lets hear the pointer.
 */
import { STOP_TASK } from "../eris/delegation";
import { stopTask } from "../eris/task-control";
import { type ErisTask, isOpen } from "../eris/tasks";
import { runGesture } from "../gesture";
import type { ShellCtx } from "./context";
import { type Child, h, listen, render } from "./dom";
import { icon } from "./icons";
import type { DeskState } from "./state";

/** The command that slides the panel in or out. */
export const TASKS_COMMAND = "desk.eris.tasks";
/** The gap between the rail's top and the button. */
const GAP = 8;

const busy = (s: DeskState) =>
  s.helpers.filter((r) => r.state === "queued" || r.state === "running");

/** m:ss of `ms`. */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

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
  const button = (key: string, words: string, press: () => void) =>
    h(
      "button",
      { class: "btn btn-outline btn-xs", type: "button", "data-key": key, onClick: press },
      words,
    );

  const taskRow = (t: ErisTask): Child => {
    const now = ctx.ticker.now();
    const open = isOpen(t);
    const said =
      t.state === "waiting"
        ? tr("taskWaiting")
        : t.state === "running"
          ? (t.now ?? tr("taskStarting"))
          : t.state === "done"
            ? (t.answer ?? tr("taskDone"))
            : tr(t.state === "stopped" ? "taskStopped" : "taskFailed");
    return h(
      "div",
      { class: "task-row", "data-state": t.state, "data-task": String(t.key) },
      h("span", { class: "task-n", "aria-hidden": "true" }, open ? String(t.n) : ""),
      h(
        "div",
        { class: "task-main" },
        h("span", { class: "task-line", title: t.line }, t.line),
        h("span", { class: "task-now" }, said),
      ),
      h("span", { class: "task-time" }, elapsed((t.endedAt ?? now) - t.startedAt)),
      open
        ? h(
            "div",
            { class: "task-acts" },
            t.state === "waiting" ? button(`task-answer-${t.key}`, tr("taskAnswer"), answer) : null,
            t.turnId
              ? button(`task-stop-${t.key}`, tr("taskStop"), () => void stopTask(ctx, t.key))
              : null,
          )
        : null,
    );
  };

  const group = (title: string, rows: Child[]): Child[] =>
    rows.length ? [h("div", { class: "pop-title task-group" }, title), ...rows] : [];

  const draw = () => {
    const s = ctx.store.get();
    const open = s.taskPanel;
    const tasks = s.erisTasks;
    const helpers = busy(s);
    const working = tasks.filter(isOpen).length + helpers.length;
    const waiting = tasks.some((t) => t.state === "waiting");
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
    render(dockButton, () => [
      icon("tasks", 20),
      working > 0 ? h("span", { class: "badge task-dock-count" }, String(working)) : null,
    ]);
    panel.setAttribute("aria-label", tr("taskPanel"));
    slide(open);
    const ended = tasks.filter((t) => !isOpen(t)).reverse();
    const helperRows = helpers.map((r) =>
      h(
        "div",
        { class: "task-row", "data-state": "running", "data-handed": r.id },
        h("span", { class: "task-n", "aria-hidden": "true" }),
        h(
          "div",
          { class: "task-main" },
          h("span", { class: "task-line", title: r.task }, r.task),
          h("span", { class: "task-now" }, r.name),
        ),
        h("span", { class: "task-time" }),
        h(
          "div",
          { class: "task-acts" },
          button(`helper-stop-${r.id}`, tr("taskStop"), () => {
            void runGesture(ctx.runtime, STOP_TASK, { id: r.id });
          }),
        ),
      ),
    );
    const rows = [
      ...group(tr("taskWaitingGroup"), tasks.filter((t) => t.state === "waiting").map(taskRow)),
      ...group(tr("taskRunningGroup"), tasks.filter((t) => t.state === "running").map(taskRow)),
      ...group(tr("taskHelpersGroup"), helperRows),
      ...group(tr("taskEndedGroup"), ended.map(taskRow)),
    ];
    // Put away, it holds nothing: what it lists is drawn as it comes out.
    if (panel.hidden) return render(panel, () => []);
    render(panel, () => [
      h(
        "div",
        { class: "task-panel-head" },
        h("span", { class: "task-panel-title" }, tr("taskPanel")),
        h("span", { class: "pop-muted" }, working > 0 ? tr("taskCount", { n: working }) : ""),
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
  // Its elapsed times move once a second while it is out and something runs.
  const tick = setInterval(() => {
    const s = ctx.store.get();
    if (s.taskPanel && s.erisTasks.some(isOpen)) draw();
  }, 1000);
  const offCommand =
    ctx.runtime.commands?.define(TASKS_COMMAND, {
      title: () => tr("taskPanelOpen"),
      owner: "desk",
      keywords: ["eris", "tasks", "작업", "에리스"],
      run: () => toggle(),
    }) ?? (() => {});
  const offs = [
    ctx.store.watch((s) => [s.erisTasks, s.helpers, s.taskPanel, s.lang, s.popover], draw),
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
    for (const watcher of watchers) watcher.disconnect();
    offCommand();
    for (const off of offs) off();
    delete root.dataset.taskPanel;
    dock.remove();
    panel.remove();
  };
}
