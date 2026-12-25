/**
 * Bottom right: what is happening now. One chip per working A2A task: the agent doing it, the goal,
 * the time since it started and its progress. Nothing at all when nothing runs.
 */
import { agentName, selectAgent } from "../system/agents";
import type { ShellCtx } from "./context";
import { h, render } from "./dom";
import { initial } from "./state";
import { IDLE } from "./ticker";

export function elapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Keep the elapsed times in `root` going, the spans of class `time` with their start in
 * `data-since`: once a second on a timer, for a frame loop would run as long as the work does
 * (ADR 0164). What draws such a span wakes the ticker, whose tick starts the timer.
 */
export function countTimes(root: HTMLElement, time: string, ctx: ShellCtx): () => void {
  let cancel: (() => void) | undefined;
  const count = () => {
    cancel = undefined;
    const spans = root.querySelectorAll<HTMLElement>(`.${time}`);
    if (spans.length === 0) return;
    const now = ctx.wall();
    for (const span of spans) span.textContent = elapsed(now - Number(span.dataset.since));
    cancel = ctx.ticker.after(1000 - (now % 1000), count);
  };
  const off = ctx.ticker.add(() => {
    if (!cancel) count();
    return IDLE;
  });
  return () => {
    off();
    cancel?.();
  };
}

export function mountRunning(root: HTMLElement, ctx: ShellCtx): () => void {
  const el = h("ul", { class: "running" });
  root.append(el);
  const draw = () => {
    const s = ctx.store.get();
    el.setAttribute("aria-label", ctx.tr("running"));
    const tasks = s.tasks.filter((t) => t.status === "working");
    el.hidden = tasks.length === 0;
    render(el, () =>
      tasks.map((t) => {
        const who = agentName(s, t.targetAgentId);
        const title = t.goal ?? ctx.tr("statusWorking");
        return h(
          "li",
          {},
          h(
            "button",
            {
              class: "run-chip",
              type: "button",
              "data-key": `run-${t.id}`,
              "data-task": t.id,
              "aria-label": `${who} · ${title}`,
              onClick: () => selectAgent(ctx, t.targetAgentId),
            },
            h("span", { class: "desk-avatar is-xs", "aria-hidden": "true" }, initial(who)),
            h("span", { class: "run-title" }, title),
            h(
              "span",
              { class: "run-time", "data-since": Date.parse(t.insertedAt) },
              elapsed(ctx.wall() - Date.parse(t.insertedAt)),
            ),
            t.progress === undefined
              ? null
              : h(
                  "span",
                  { class: "run-progress", "aria-hidden": "true" },
                  h("span", {
                    class: "run-bar",
                    style: { width: `${Math.round(t.progress * 100)}%` },
                  }),
                ),
          ),
        );
      }),
    );
  };
  draw();
  const offs = [
    ctx.store.watch(
      // In the desk's language, which may come after the list was made (issue 1680).
      (s) => [s.tasks, s.agents, s.lang],
      () => {
        draw();
        ctx.ticker.wake();
      },
    ),
    countTimes(el, "run-time", ctx),
  ];
  return () => {
    for (const off of offs) off();
    el.remove();
  };
}
