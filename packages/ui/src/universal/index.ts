// The universal views without a DOM (ADR 0087): entries read through a map into rows, and each
// presentation's model. `<desk-universal-view>` (@endue-ai/ui/elements) draws them; apps and tests
// may use them directly.

export {
  type AttentionEntry,
  type AttentionGroup,
  type AttentionModel,
  type AttentionScope,
  attentionOf,
  minutesOf,
  offered,
  recordOf,
} from "./attention";
export { type Axis, axisOf } from "./axis";
export { type ConditionScope, conditionValue, holds, holdsOne } from "./conditions";
export {
  type ChartModel,
  type ChartPoint,
  chartOf,
  type DetailField,
  type DetailModel,
  detailOf,
  type StatModel,
  statOf,
} from "./figures";
export {
  type CalendarCell,
  type CalendarEntry,
  type CalendarModel,
  type CalendarRange,
  calendarOf,
  type KanbanColumn,
  kanbanOf,
  type TimelineDay,
  type TimelineModel,
  type TimelineRow,
  timelineOf,
} from "./layout";
export {
  byStart,
  mapOf,
  movedTo,
  rowsOf,
  toneOf,
  UNIVERSAL_ROLES,
  type UniversalRow,
  type UniversalTone,
  valueAt,
  withValueAt,
} from "./rows";
export { type ChartSeries, MAX_SERIES, type SeriesModel, seriesOf } from "./series";
export {
  type AgentModel,
  type AgentStep,
  agentOf,
  type ChatDay,
  type ChatMessage,
  chatOf,
  isMine,
  listOf,
  type TextSection,
  textOf,
} from "./talk";
export {
  type Filled,
  filledNothing,
  fillTemplate,
  type Lookup,
  relativeText,
  sinceText,
} from "./template";
export {
  addDays,
  addMonths,
  dayLabel,
  dayOf,
  dayStart,
  durationText,
  timeText,
  type UniversalEnv,
  whenOf,
} from "./time";

/** The presentations, in the switcher's default order. */
export const UNIVERSAL_TYPES = [
  "list",
  "kanban",
  "timeline",
  "calendar",
  "text",
  "chat",
  "agent",
  "chart",
  "stat",
  "detail",
  "attention",
] as const;
