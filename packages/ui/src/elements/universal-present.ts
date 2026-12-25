// Which presentation desk-universal-view draws: each type's model (../universal) through its drawing.
import type { UniversalOptions, UniversalType } from "@endue-ai/bridge";
import {
  agentOf,
  type CalendarRange,
  calendarOf,
  chartOf,
  chatOf,
  detailOf,
  kanbanOf,
  listOf,
  statOf,
  textOf,
  timelineOf,
  type UniversalEnv,
  type UniversalRow,
} from "../universal";
import { drawChart } from "./universal-chart";
import type { ChartPick } from "./universal-chart-pick";
import {
  type Drawing,
  drawAgent,
  drawCalendar,
  drawChat,
  drawKanban,
  drawList,
  drawText,
  drawTimeline,
} from "./universal-draw";
import { drawDetail, drawStat, roleLabel } from "./universal-figures";

/** What a presentation asks of the element beyond drawing its rows. */
export interface Presenting {
  options: UniversalOptions;
  empty: string | undefined;
  /** The entry in focus, for detail. */
  active: string | null;
  /** The calendar's period, and the person moving it. */
  anchor: string | undefined;
  range(anchor: string, range: CalendarRange): void;
  /** A card dragged on the board, and the column it was dropped on. */
  drag(row: UniversalRow): void;
  drop(group: string): void;
  /** A chart's picked x position, which the element keeps. */
  chart: ChartPick;
  /** Needs you, which the element keeps a model of. */
  attention(): HTMLElement;
}

/** Put what was drawn in the body. A chart drawn in place is there already, and is not moved. */
export function show(body: HTMLElement, drawn: HTMLElement): void {
  if (body.children.length !== 1 || body.children[0] !== drawn) body.replaceChildren(drawn);
}

export function present(
  type: UniversalType,
  rows: UniversalRow[],
  env: UniversalEnv,
  d: Drawing,
  p: Presenting,
): HTMLElement {
  const options = p.options;
  switch (type) {
    case "timeline":
      return drawTimeline(timelineOf(rows, env, options.order ?? "asc"), d);
    case "calendar": {
      const range = options.range ?? "month";
      const model = calendarOf(rows, env, { range, ...(p.anchor ? { anchor: p.anchor } : {}) });
      return drawCalendar(model, d, (anchor) => p.range(anchor, range));
    }
    case "kanban":
      return drawKanban(kanbanOf(rows, options.groups ?? []), d, { start: p.drag, drop: p.drop });
    case "text":
      return drawText(textOf(rows), d);
    case "chat":
      return drawChat(chatOf(rows, env, options.me), d);
    case "agent":
      return drawAgent(agentOf(rows, env), d);
    case "chart":
      return drawChart(chartOf(rows, env, options.chart), d, p.chart, env.locale);
    case "stat":
      return drawStat(statOf(rows, options.aggregate), p.empty, env.locale);
    case "detail":
      return drawDetail(detailOf(rows, env, p.active, roleLabel(d)), d);
    case "attention":
      return p.attention();
    default:
      return drawList(listOf(rows, options.order), d);
  }
}
