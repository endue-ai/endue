import type { ParamsOf, ResultOf } from "@endue-ai/bridge";

type Operation =
  | "access"
  | "list"
  | "get"
  | "create"
  | "start"
  | "run"
  | "command"
  | "cost"
  | "history"
  | "attention"
  | "resolve"
  | "results"
  | "result"
  | "version"
  | "accept"
  | "clear"
  | "analytics"
  | "audit";
export type WorkClient = {
  [M in Operation]: (
    space: string,
    fields: Omit<ParamsOf<`studio.work.${M}`>, "spaceId" | "scope">,
  ) => Promise<ResultOf<`studio.work.${M}`>>;
};
