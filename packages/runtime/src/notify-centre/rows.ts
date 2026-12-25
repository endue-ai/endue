/**
 * The notification centre's rows (#307): the history under Today and Earlier (the local calendar
 * day of the wall clock), newest first, and one row a notice: its app's mark (ADR 0944) and name, its
 * time, its title and body, its picture (ADR 0958), its actions, and a Dismiss. A running app's notice opens what it is about
 * (ADR 0113): its words are a button, as its text is on the status line.
 */
import type { Language } from "@endue-ai/bridge";
import { appMark, timeOf } from "@endue-ai/ui";
import type { Notice, NoticeAction } from "../notify";
import { faceOfApp } from "../shell/app-icons";
import { h } from "../shell/dom";
import { icon } from "../shell/icons";
import { centreText } from "./copy";

export type GroupKey = "today" | "earlier";

export interface Group {
  key: GroupKey;
  notices: Notice[];
}

const dayOf = (time: number) => new Date(time).toDateString();

/** The history (newest first) by day; a notice of no known time is one of the earlier ones. */
export function groupsOf(history: readonly Notice[], now: number): Group[] {
  const today: Notice[] = [];
  const earlier: Notice[] = [];
  for (const notice of history) {
    const of = notice.time !== undefined && dayOf(notice.time) === dayOf(now) ? today : earlier;
    of.push(notice);
  }
  const groups: Group[] = [
    { key: "today", notices: today },
    { key: "earlier", notices: earlier },
  ];
  return groups.filter((group) => group.notices.length > 0);
}

/** What a row needs of the centre. */
export interface RowContext {
  lang: Language;
  now: number;
  /** An app's name for people: app.list's. */
  appName(caller: string): string;
  /** Whether a notice has a running app to open. */
  opens(notice: Notice): boolean;
  open(notice: Notice): void;
  act(notice: Notice, action: NoticeAction): void;
  dismiss(notice: Notice): void;
}

/** Whose notice it is: the app's mark, or the desk's own bell; a failure stands at its corner. */
function whose(notice: Notice, name: string): HTMLElement {
  const badge = notice.level === "error" ? ({ text: "!", tone: "danger" } as const) : undefined;
  return notice.caller === "desk"
    ? appMark({ icon: "bell", letters: "" }, "md", badge)
    : appMark(faceOfApp(notice.caller, name), "md", badge);
}

/** One notice's row. */
export function rowOf(notice: Notice, ctx: RowContext): HTMLLIElement {
  const { lang } = ctx;
  const name = notice.caller === "desk" ? centreText(lang, "desk") : ctx.appName(notice.caller);
  const when = notice.time;
  const meta = h(
    "span",
    { class: "desk-notify-meta" },
    h("span", { class: "desk-notify-app" }, name),
    when === undefined
      ? null
      : h("time", { datetime: new Date(when).toISOString() }, timeOf(when, ctx.now, lang)),
  );
  const picture = notice.picture;
  const words = [
    meta,
    h("span", { class: "desk-notify-row-title" }, notice.title),
    notice.body ? h("span", { class: "desk-notify-row-body" }, notice.body) : null,
    picture
      ? h("img", {
          class: "desk-notify-picture",
          src: picture.src,
          alt: picture.alt,
          width: String(picture.width),
          height: String(picture.height),
          decoding: "async",
        })
      : null,
  ];
  const text = ctx.opens(notice)
    ? h(
        "button",
        {
          type: "button",
          class: "menu-item desk-notify-text desk-notify-open",
          "data-key": `open-${notice.id}`,
          onClick: () => ctx.open(notice),
        },
        words,
      )
    : h("div", { class: "desk-notify-text" }, words);
  const actions = (notice.actions ?? []).map((action, i) =>
    h(
      "button",
      {
        type: "button",
        class: "btn btn-xs btn-outline desk-notify-action",
        "data-key": `action-${notice.id}-${i}`,
        onClick: () => ctx.act(notice, action),
      },
      action.label,
    ),
  );
  const dismiss = h(
    "button",
    {
      type: "button",
      class: "icon-button desk-notify-dismiss",
      "aria-label": centreText(lang, "dismiss"),
      title: centreText(lang, "dismiss"),
      onClick: () => ctx.dismiss(notice),
    },
    icon("close", 14),
  );
  return h(
    "li",
    {
      role: "listitem",
      class: "desk-notify-row",
      tabindex: "-1",
      "data-id": notice.id,
      "data-level": notice.level,
    },
    whose(notice, name),
    text,
    actions.length > 0 ? h("div", { class: "desk-notify-actions" }, actions) : null,
    dismiss,
  );
}
