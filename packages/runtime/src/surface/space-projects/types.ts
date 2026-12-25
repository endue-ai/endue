import type { ParamsOf, ResultOf } from "@endue-ai/bridge";

type ProjectOperation =
  | "list"
  | "get"
  | "create"
  | "update"
  | "close"
  | "tickets"
  | "ticket"
  | "createTicket"
  | "startTicket"
  | "closeTicket"
  | "assignTicket"
  | "events"
  | "queue"
  | "setQueue"
  | "setPlan"
  | "dispute";
export type ProjectClient = {
  [A in ProjectOperation]: (
    spaceId: string,
    fields: Omit<ParamsOf<`studio.projects.${A}`>, "spaceId" | "scope">,
  ) => Promise<ResultOf<`studio.projects.${A}`>>;
};
