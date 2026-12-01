import type {
  Language,
  StudioWorkAccess,
  StudioWorkAnalytics,
  StudioWorkAttentionList,
  StudioWorkAttentionState,
  StudioWorkAudit,
  StudioWorkCost,
  StudioWorkHistory,
  StudioWorkItemDetail,
  StudioWorkItems,
  StudioWorkResultDetail,
  StudioWorkResults,
  StudioWorkRoomFilter,
  StudioWorkRun,
  StudioWorkStatusFilter,
} from "@endue-ai/bridge";
import type { WorkClient } from "./types";
export type View =
  | "list"
  | "new"
  | "item"
  | "run"
  | "history"
  | "results"
  | "result"
  | "attention"
  | "insights"
  | "blocked"
  | "audit";
export type Route = { view: View; id?: string };
export interface Data {
  access: StudioWorkAccess;
  list?: StudioWorkItems;
  item?: StudioWorkItemDetail;
  run?: StudioWorkRun;
  cost?: StudioWorkCost;
  costError?: string;
  history?: StudioWorkHistory;
  results?: StudioWorkResults;
  result?: StudioWorkResultDetail;
  attention?: StudioWorkAttentionList;
  analytics?: StudioWorkAnalytics;
  audit?: StudioWorkAudit;
}
export interface Filters {
  page: number;
  status: StudioWorkStatusFilter;
  rooms: StudioWorkRoomFilter;
  roomId: string;
  attention: StudioWorkAttentionState;
  days: number;
  cursor?: string;
}
export type Lang = () => Language;
export async function readView(
  api: WorkClient,
  space: string,
  r: Route,
  f: Filters,
  reconcile = false,
): Promise<Data> {
  const access = await api.access(space, {});
  const id = r.id ?? "";
  const d: Data = { access };
  switch (r.view) {
    case "new":
      if (reconcile)
        d.list = await api.list(space, { page: 1, limit: 20, status: "all", rooms: "all" });
      break;
    case "list":
      d.list = await api.list(space, { page: f.page, limit: 20, status: f.status, rooms: f.rooms });
      break;
    case "item":
      d.item = await api.get(space, { itemId: id });
      break;
    case "run":
      d.run = await api.run(space, { runId: id });
      if (access.cost) {
        try {
          d.cost = await api.cost(space, { runId: id });
        } catch (e) {
          d.costError = e instanceof Error ? e.message : String(e);
        }
      }
      break;
    case "history":
      d.history = await api.history(space, { itemId: id });
      break;
    case "results":
      d.results = await api.results(space, {
        page: f.page,
        limit: 20,
        ...(f.roomId && { roomId: f.roomId }),
      });
      break;
    case "result":
      d.result = await api.result(space, { resultId: id });
      break;
    case "attention":
    case "blocked":
      d.attention = await api.attention(space, {
        state: r.view === "blocked" ? "open" : f.attention,
      });
      break;
    case "insights":
      if (access.audit) d.analytics = await api.analytics(space, { days: f.days });
      break;
    case "audit":
      if (access.audit)
        d.audit = await api.audit(space, { limit: 20, ...(f.cursor && { cursor: f.cursor }) });
      break;
  }
  return d;
}
