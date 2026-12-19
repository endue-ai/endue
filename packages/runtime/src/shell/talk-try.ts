/**
 * "Say this": in a person's first week, over the folded talk line, three lines Eris acts on with
 * no brain (ADR 0811): what she can do here, a screenshot, the volume down. A press sends the line
 * as if typed; a line sent leaves the row, and the row goes for good once all three were tried,
 * the week is over, or the person closes it. The desk's store keeps when the week began
 * (`talk.try`). The talk pill hides the row while the line is open, asks, carries something or
 * talks to an agent (talk-over.css).
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellCtx } from "./context";
import type { CopyKey } from "./copy";
import { h, listen } from "./dom";
import { icon } from "./icons";

/** Where the desk's store keeps the row's week. */
export const TRY_KEY = "talk.try";
/** How long the row is offered after the desk first showed it. */
export const TRY_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The lines, in the order they stand; each its words in the desk's language. */
export const TRIES = ["abilities", "screenshot", "quieter"] as const;
export type Try = (typeof TRIES)[number];
const WORDS: Record<Try, CopyKey> = {
  abilities: "tryAbilities",
  screenshot: "tryScreenshot",
  quieter: "tryQuieter",
};

/** What the store keeps: when the week began, the lines sent, and whether it was closed. */
export interface Tried {
  since: number;
  used: Try[];
  closed: boolean;
}

const isTry = (value: unknown): value is Try => (TRIES as readonly unknown[]).includes(value);

/** The kept record, or a new week from `now` when there is none or it is not one. */
export function triedOf(value: unknown, now: number): Tried {
  const v = value as Partial<Tried> | null | undefined;
  if (typeof v?.since !== "number" || !Number.isFinite(v.since)) {
    return { since: now, used: [], closed: false };
  }
  const used = Array.isArray(v.used) ? v.used.filter(isTry) : [];
  return { since: v.since, used: [...new Set(used)], closed: v.closed === true };
}

/** The lines still offered at `now`: none once closed, past the week, or all tried. */
export function offered(tried: Tried, now: number): Try[] {
  if (tried.closed || now - tried.since >= TRY_DAYS * DAY_MS || now < tried.since) return [];
  return TRIES.filter((line) => !tried.used.includes(line));
}

/**
 * Mount the row in `root` (the composer; TalkChrome sets it over the capsule). `say` sends a line
 * as the talk line does. Without the desk's store (`core`) there is no row.
 */
export function mountTalkTry(
  root: HTMLElement,
  ctx: ShellCtx,
  core: BridgeClient | undefined,
  say: (text: string) => void,
): () => void {
  if (!core) return () => {};
  const row = h("div", { class: "talk-try", role: "group", hidden: true });
  root.append(row);
  let tried: Tried | undefined;
  let gone = false;

  const keep = () => {
    if (tried) void core.call("store.set", { key: TRY_KEY, value: tried }).catch(() => {});
  };
  const draw = () => {
    const lines = tried ? offered(tried, ctx.wall()) : [];
    row.hidden = lines.length === 0;
    // The folded pill cuts what lies outside it, except what it carries (talk-over.css).
    root.toggleAttribute("data-trying", !row.hidden);
    if (row.hidden) return void row.replaceChildren();
    row.setAttribute("aria-label", ctx.tr("tryLabel"));
    const lead = h("span", { class: "talk-try-lead" }, icon("mic", 14), ctx.tr("tryLead"));
    const chips = lines.map((line) => {
      const words = ctx.tr(WORDS[line]);
      return h(
        "button",
        {
          class: "desk-chip talk-try-chip",
          type: "button",
          "data-try": line,
          onClick: () => {
            if (!tried) return;
            tried = { ...tried, used: [...tried.used, line] };
            keep();
            say(words);
            draw();
          },
        },
        `“${words}”`,
      );
    });
    const close = h(
      "button",
      {
        class: "talk-try-close icon-button",
        type: "button",
        "aria-label": ctx.tr("tryClose"),
        title: ctx.tr("tryClose"),
        onClick: () => {
          if (!tried) return;
          tried = { ...tried, closed: true };
          keep();
          draw();
        },
      },
      icon("close", 12),
    );
    row.replaceChildren(lead, ...chips, close);
  };

  // After the desk's start, so the row never holds the start's calls nor flashes during it.
  void (ctx.started ?? Promise.resolve())
    .then(() => core.call("store.get", { key: TRY_KEY }))
    .then(
      (stored) => (stored as { value?: unknown } | undefined)?.value,
      () => undefined,
    )
    .then((value) => {
      if (gone) return;
      const now = ctx.wall();
      tried = triedOf(value, now);
      if (tried.since === now) keep();
      draw();
    });

  const offs = [ctx.store.watch((s) => [s.lang], draw), listen(window, "focus", draw)];
  return () => {
    gone = true;
    for (const off of offs) off();
    row.remove();
    root.removeAttribute("data-trying");
  };
}
