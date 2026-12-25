// desk-universal-view's head and events: the switcher between presentations, the status line, and
// the details its events carry.
import type {
  UniversalAction,
  UniversalEntry,
  UniversalType,
  UniversalView,
} from "@endue-ai/bridge";
import type { CalendarRange, UniversalRow } from "../universal";
import { element } from "./base";
import { type UiWord, uiWord } from "./words";

/** A view as the element reads it: everything a UniversalView says but where the entries come from. */
export type DeskUniversalViewSpec = Omit<UniversalView, "source"> &
  Partial<Pick<UniversalView, "source">>;
/** What `desk-select` carries: the row and the entry as the source gave it. */
export type DeskUniversalSelectDetail = {
  row: UniversalRow;
  entry: UniversalEntry;
  /**
   * In a view with actions: the first offered on the entry (absent when none is), the rule that
   * kept it and its seen mark, which an Enter or a click runs (ADR 0542).
   */
  action?: UniversalAction;
  rule?: string;
  seen?: boolean;
};
/** `desk-move` (cancelable): a card moved between columns. Not cancelled, the element moves it. */
export type DeskUniversalMoveDetail = Omit<DeskUniversalSelectDetail, "action"> & {
  from: string;
  to: string;
};
/** `desk-send` (cancelable): the composer's text. Not cancelled, the composer empties. */
export type DeskUniversalSendDetail = { text: string };
/** `desk-type`: the person switched the presentation. */
export type DeskUniversalTypeDetail = { type: UniversalType };
/** `desk-range`: the calendar moved to another period. */
export type DeskUniversalRangeDetail = { anchor: string; range: CalendarRange };
/**
 * `desk-action`: an action ran on an entry, by its button or its key: the action, the entry, the
 * attention rule that kept it and whether the person had seen it.
 */
export type DeskUniversalActionDetail = DeskUniversalSelectDetail & {
  action: UniversalAction;
  seen: boolean;
  /** The facet's item a row of the detail's list form runs the action on (ADR 0544). */
  item?: unknown;
};
/**
 * `desk-point`: the person picked an x position of a chart, or let go of it (`index` null): where
 * it stands from 0, its name, its values (one per series by name, or the one value) and the same
 * in words, as the chart says them: "Mon: Seoul 3, Busan 7 mm" (ADR 0887).
 */
export type DeskUniversalPointDetail = {
  index: number | null;
  label?: string;
  values?: Array<{ series?: string; value: number }>;
  words?: string;
};
/** `desk-command`: one of the view's keys ran its command, which belongs to no entry. */
export type DeskUniversalCommandDetail = { command: string; args?: unknown };

/** "Needs you" in the elements' languages: the switcher's name for attention. */
const NEEDS_YOU: Record<string, string> = {
  en: "Needs you",
  ko: "확인 필요",
  ja: "対応待ち",
  zh: "待你处理",
  fr: "À traiter",
  de: "Braucht dich",
};

/** A presentation's name in the switcher. */
export function typeName(node: Element, type: UniversalType): string {
  if (type !== "attention") return uiWord(node, `view.${type}` as UiWord) ?? type;
  // Some hosts (and the elements' test DOM) lack closest or a document element: English then.
  const near = typeof node.closest === "function" ? node.closest("[lang]") : null;
  const lang = (near?.getAttribute("lang") ?? node.ownerDocument?.documentElement?.lang ?? "")
    .toLowerCase()
    .split("-")[0];
  return NEEDS_YOU[lang ?? ""] ?? NEEDS_YOU.en ?? type;
}

/** The switcher's tabs: the view's types, with the one shown first when the view lacks it. */
export function drawSwitch(
  host: Element,
  bar: HTMLElement,
  view: DeskUniversalViewSpec | null,
  type: UniversalType,
  pick: (type: UniversalType) => void,
): void {
  const types = [...(view?.types ?? [])];
  if (!types.includes(type)) types.unshift(type);
  bar.hidden = types.length < 2;
  bar.setAttribute("aria-label", uiWord(host, "view.showAs"));
  bar.replaceChildren(
    ...types.map((each) => {
      const tab = element("button", {
        type: "button",
        role: "tab",
        "data-type": each,
        "aria-selected": String(each === type),
        tabindex: each === type ? "0" : "-1",
      });
      tab.textContent = typeName(host, each);
      tab.addEventListener("click", () => pick(each));
      return tab;
    }),
  );
}
