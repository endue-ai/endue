/** Pieces both endue windows draw (ADR 0129): a notice, an avatar, Studio's facts, a list, buttons. */
import { productText } from "@endue-ai/ui";
import { failure, failureLine, failureWords } from "../../failure";
import type { ShellCtx } from "../../shell/context";
import { type Child, h } from "../../shell/dom";
import { facePicture, flipCard as turn } from "../../system/endue";
import type { EndueState, Read } from "../../system/endue-ids";
import { type EndueKey, endueText } from "./copy";
import type { Fact, Line } from "./model";

export const text = (ctx: ShellCtx, key: EndueKey, vars?: Record<string, string | number>) =>
  endueText(ctx.store.get().lang, key, vars);

/** What did not go through, in the desk's words; what endue AI answered is behind Details. */
export const failed = (ctx: ShellCtx, key: EndueKey, error: unknown, retry?: () => void) =>
  failureLine({ title: text(ctx, key), error, ...(retry && { retry }) });

/** In place of a window's content while endue AI cannot be reached. */
export const offline = (ctx: ShellCtx, retry: () => void): HTMLElement =>
  failure({
    title: text(ctx, "barOffline"),
    fix: failureWords({ code: "offline" }, ctx.store.get().lang).fix,
    retry,
    look: "page",
  });

/** What a window says while it has nothing to show: signed out, reading, gone or unreachable. */
export function notice(ctx: ShellCtx, endue: EndueState, retry: () => void): HTMLElement {
  if (endue.state === "offline") return offline(ctx, retry);
  const key: EndueKey =
    endue.state === "off" ? "signedOut" : endue.state === "loading" ? "reading" : "gone";
  return h(
    "div",
    { class: "endue-notice", role: "status" },
    h("p", {}, text(ctx, key)),
    endue.state === "ready"
      ? h(
          "button",
          { class: "btn btn-xs btn-outline", type: "button", onClick: retry },
          text(ctx, "refresh"),
        )
      : null,
  );
}

/** A read that failed or is under way, said under the card's head. */
export function readLine(ctx: ShellCtx, read: Read<unknown> | undefined, retry: () => void): Child {
  if (read?.state === "loading")
    return h("p", { class: "endue-read", role: "status" }, text(ctx, "reading"));
  if (read?.state !== "failed") return null;
  if (!read.signedOut) return failed(ctx, "readFailed", read.why, retry);
  return failureLine({ text: text(ctx, "signedOut"), tone: "attention", icon: "lock", retry });
}

export interface Avatar {
  initial: string;
  /** The colour it has on endue. */
  colour?: string;
  size?: "sm" | "lg";
  /** The face the core read (ADR 0232). */
  picture?: string;
  /** A space, which has corners as in the agent bar: an agent and a person are round. */
  space?: boolean;
  /** At work now: the star is on it. */
  working?: boolean;
}

/** An avatar (record.css): the face when there is one, else the initial, on the colour it has. */
export function avatar({ initial, colour, size, picture, space, working }: Avatar): HTMLElement {
  const face = facePicture(picture);
  const classes = [
    "desk-avatar",
    size && `is-${size}`,
    space && "is-agent",
    colour && "has-colour",
  ];
  return h(
    "span",
    {
      class: classes.filter(Boolean).join(" "),
      "aria-hidden": "true",
      ...(colour ? { style: { "--endue-accent": colour } } : {}),
    },
    face ? h("img", { src: face, alt: "", draggable: "false" }) : initial,
    working ? h("span", { class: "desk-star is-small" }) : null,
  );
}

export function facts(list: Fact[]): HTMLElement {
  return h(
    "dl",
    { class: "endue-facts" },
    list.map((fact) =>
      h(
        "div",
        {
          class: "endue-fact",
          "data-fact": fact.key,
          ...(fact.tone ? { "data-tone": fact.tone } : {}),
        },
        h("dt", {}, fact.label),
        h("dd", {}, productText(fact.value)),
      ),
    ),
  );
}

export function lines(title: string, list: Line[], key: string): Child {
  if (!list.length) return null;
  return [
    h("h3", { class: "endue-section" }, title),
    h(
      "ul",
      { class: "endue-lines", "data-list": key },
      list.map((line) =>
        h(
          "li",
          { class: "endue-line", ...(line.tone ? { "data-tone": line.tone } : {}) },
          h("span", { class: "endue-line-title" }, line.title),
          h("span", { class: "endue-line-meta" }, line.meta),
        ),
      ),
    ),
  ];
}

/**
 * The turn, in each face's head so it is in sight however long the face is: Studio on the front,
 * Card on the back. It takes the focus after a turn.
 */
export function flipButton(ctx: ShellCtx, side: "front" | "back", view: string): HTMLElement {
  return h(
    "button",
    {
      class: `btn btn-xs ${side === "front" ? "btn-primary" : "btn-outline"} endue-turn`,
      type: "button",
      "data-key": `${side}-flip-${view}`,
      "data-flip-focus": "",
      "data-action": side === "front" ? "studio" : "card",
      title: text(ctx, side === "front" ? "studioHint" : "backHint"),
      onClick: () => turn(ctx, view, side === "front"),
    },
    text(ctx, side === "front" ? "studio" : "backToCard"),
  );
}

/** What a card's foot offers: the action's name, its words and what a press does. */
export type Page = [action: string, label: EndueKey, run: () => void];

/**
 * A face's foot: Read again on the back, and the card's own actions on both, each inside the desk
 * (the Agents Studio for an agent).
 */
export function actions(
  ctx: ShellCtx,
  side: "front" | "back",
  pages: Page[],
  retry: () => void,
): HTMLElement {
  return h(
    "div",
    { class: "endue-actions" },
    side === "back"
      ? h(
          "button",
          { class: "btn", type: "button", "data-action": "refresh", onClick: retry },
          text(ctx, "refresh"),
        )
      : null,
    h("span", { class: "endue-spacer" }),
    pages.map(([action, label, run]) =>
      h(
        "button",
        {
          class: "btn btn-xs",
          type: "button",
          "data-action": action,
          title: text(ctx, "pageHint"),
          onClick: run,
        },
        text(ctx, label),
      ),
    ),
  );
}
