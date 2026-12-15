/**
 * The task panel's side of Eris's threads (ADR 0767, `eris/thread-link.ts`). Pointing at a task in
 * the panel, at one of its steps or at handed work, or focusing it, lights its threads on the desk
 * (`erisThreadLit`); leaving the panel, or putting it away, puts them back. A thread pressed on the desk says what opens
 * here (`erisThreadPicked`): `task-panel.ts` unfolds it, and its row comes into view, marked for
 * `MARK_MS`.
 */
import type { ThreadPick } from "../eris/thread-link";
import type { ShellCtx } from "./context";
import { listen } from "./dom";

/** How long the row a pressed thread opens stays marked. */
export const MARK_MS = 1600;

/** What `el`, in the panel, points at: handed work, a task's step, or the task. */
export function pickAt(el: Element | null): ThreadPick | null {
  const row = el?.closest<HTMLElement>(".task-row[data-task]");
  const task = row ? Number(row.dataset.task) : undefined;
  const helper = el?.closest<HTMLElement>("[data-helper]")?.dataset.helper;
  if (helper) return task === undefined ? { helper } : { task, helper };
  if (task === undefined) return null;
  const place = el?.closest<HTMLElement>(".task-step[data-row]")?.dataset.row;
  return place ? { task, place } : { task };
}

/** The row in `panel` that `pick` opens to: its handed work's, its step's, else its task's. */
export function rowFor(panel: ParentNode, pick: ThreadPick): HTMLElement | null {
  const task =
    pick.task === undefined
      ? null
      : panel.querySelector<HTMLElement>(`.task-row[data-task="${pick.task}"]`);
  const within = (selector: string) =>
    task?.querySelector<HTMLElement>(selector) ?? panel.querySelector<HTMLElement>(selector);
  if (pick.helper) return within(`[data-helper="${CSS.escape(pick.helper)}"]`) ?? task;
  if (pick.place) return within(`.task-step[data-row="${CSS.escape(pick.place)}"]`) ?? task;
  return task;
}

/** Light the threads of what the pointer or focus is on in `panel`; returns the end. */
export function lightFrom(panel: HTMLElement, ctx: Pick<ShellCtx, "store">): () => void {
  const set = (pick: ThreadPick | null) => {
    if (JSON.stringify(pick) === JSON.stringify(ctx.store.get().erisThreadLit)) return;
    ctx.store.set({ erisThreadLit: pick });
  };
  const on = (e: Event) => set(pickAt(e.target instanceof Element ? e.target : null));
  const offs = [
    listen(panel, "pointerover", on),
    listen(panel, "pointerleave", () => set(null)),
    listen(panel, "focusin", on),
    listen(panel, "focusout", (e) => {
      const next = (e as FocusEvent).relatedTarget;
      if (!(next instanceof Node && panel.contains(next))) set(null);
    }),
    // Put away, the panel points at nothing.
    ctx.store.watch(
      (s) => s.taskPanel,
      (open) => {
        if (!open) set(null);
      },
    ),
  ];
  return () => {
    for (const off of offs) off();
    set(null);
  };
}
