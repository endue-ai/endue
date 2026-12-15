/**
 * What is being done in a window, told in its title bar (ADR 0760): a small tag in the bar's empty
 * part, between its heading and its tools, never over either, such as "Eris · reading 2/4". It
 * names who works there (Eris, or the agent her task handed the work to), what they do (reading or
 * writing where the place's latest answer said so, an agent's last step, JN-02, waiting for the
 * person, failed) and, when her plan says how many steps it has, which step she is at. On the
 * window the person is using it says she works quietly. It shows while a thread of her work is out
 * to the window or on it, or an agent's thread looks at it (the Git and terminal windows on its
 * folder, JN-06), and goes when the thread is done with, runs back or is pulled.
 */
import type { Language } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import type { DeskState } from "../shell/state";
import { erisText } from "./copy";
import type { Plan } from "./progress";
import type { PlacedThread, ThreadColour } from "./threads";
import { windowInUse } from "./visiting";

/** A tag: its words and the colour it takes, `quiet` on the window the person is using. */
export interface Tag {
  text: string;
  tone: ThreadColour | "quiet";
}

/** The phases a tag shows in, best first. */
const SHOWN: Record<string, number> = { waiting: 0, cut: 1, on: 2, out: 3 };

/** The thread that tells window `id`'s tag: waiting, then failed, then under way; the lead first. */
function threadOn(threads: readonly PlacedThread[], id: string): PlacedThread | undefined {
  const rank = (t: PlacedThread) => (SHOWN[t.phase] ?? 9) * 2 + (t.lead ? 0 : 1);
  return threads
    .filter((t) => (t.windows.includes(id) || !!t.looks?.includes(id)) && t.phase in SHOWN)
    .sort((a, b) => rank(a) - rank(b))[0];
}

/** Which step of how many, as "2/4", when the plan says how many. */
function stepOf(plan: Plan | undefined): string {
  const total = plan?.total ?? 0;
  if (total < 2) return "";
  return ` ${Math.min((plan?.done ?? 0) + 1, total)}/${total}`;
}

/** Window `id`'s tag in `s`, if a thread of her work is at it now. */
export function tagOf(s: DeskState, id: string): Tag | undefined {
  const thread = threadOn(s.erisThreads, id);
  if (!thread) return undefined;
  const lang = s.lang as Language;
  const agent = thread.kind === "handed" || thread.kind === "agent";
  const who = agent ? thread.name : "Eris";
  const task = s.erisTasks.find((t) => t.key === thread.task);
  const quiet = windowInUse(s) === id;
  const kind = thread.focus?.regions.at(-1)?.kind;
  const doing =
    thread.phase === "waiting"
      ? erisText(lang, "tag.waiting")
      : thread.phase === "cut"
        ? erisText(lang, "tag.failed")
        : quiet
          ? erisText(lang, "tag.quiet")
          : agent && thread.gist && thread.phase === "on"
            ? thread.gist
            : erisText(
                lang,
                kind === "write" ? "tag.writing" : kind ? "tag.reading" : "tag.working",
              );
  const step = thread.phase === "on" || thread.phase === "out" ? stepOf(task?.plan) : "";
  const tone =
    quiet && thread.phase !== "waiting" && thread.phase !== "cut" ? "quiet" : thread.colour;
  return { text: `${who} · ${doing}${step}`, tone };
}

/**
 * Keep window `id()`'s tag in its title bar `bar`, before its tools, there only while it has one;
 * returns its end. The tag hears nothing and is read out by nobody: the task panel says the same.
 */
export function mountWindowTag(
  ctx: Pick<ShellCtx, "store">,
  bar: HTMLElement,
  id: () => string,
): () => void {
  let tag: HTMLElement | undefined;
  const show = () => {
    const now = tagOf(ctx.store.get(), id());
    if (!now) {
      tag?.remove();
      tag = undefined;
      return;
    }
    if (!tag) {
      tag = h("span", { class: "eris-window-tag", "aria-hidden": "true" });
      bar.insertBefore(tag, bar.querySelector(".surface-tools"));
    }
    if (tag.textContent !== now.text) tag.textContent = now.text;
    if (tag.dataset.tone !== now.tone) tag.dataset.tone = now.tone;
  };
  const off = ctx.store.watch((s) => [s.erisThreads, s.erisTasks, s.focused, s.lang], show);
  show();
  return () => {
    off();
    tag?.remove();
  };
}
