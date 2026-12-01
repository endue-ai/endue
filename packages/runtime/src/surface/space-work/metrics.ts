import type { StudioWorkAnalytics } from "@endue-ai/bridge";
import { type Child, h } from "../../shell/dom";
import type { Word, Words } from "./controls";

function table(w: Words, title: Word, headers: Word[], rows: (string | number)[][]) {
  if (!rows.length) return null;
  return h(
    "details",
    {},
    h("summary", {}, w(title)),
    h(
      "table",
      {},
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          headers.map((k) => h("th", { scope: "col" }, w(k))),
        ),
      ),
      h(
        "tbody",
        {},
        rows.map((row) =>
          h(
            "tr",
            {},
            row.map((cell) => h("td", {}, cell)),
          ),
        ),
      ),
    ),
  );
}
export function metrics(w: Words, a: StudioWorkAnalytics, cost: boolean): Child[] {
  const names = {
    active_people: "activePeople",
    active_agents: "activeAgents",
    reactions: "reactions",
    median_first_reply_seconds: "replyTime",
    credits_spent: "aggregateCredits",
  } as const;
  return [
    Object.entries(names).map(([k, word]) => {
      const key = k as keyof typeof names;
      const current = a.totals[key],
        previous = a.previous[key];
      if (current === undefined || (key === "credits_spent" && !cost)) return null;
      return h(
        "p",
        {},
        `${w(word)} ${current}${previous === undefined ? "" : ` · ${w("lastPeriod")} ${previous}`}`,
      );
    }),
    table(
      w,
      "daily",
      ["date", "memberMessages", "agentMessages", "runs"],
      (a.daily ?? []).map((r) => [r.date, r.user_messages, r.agent_messages, r.runs]),
    ),
    table(
      w,
      "agents",
      ["agent", "messages", "runs", "failed"],
      (a.agents ?? []).map((r) => [r.name ?? w("agent"), r.messages, r.runs, r.runs_failed]),
    ),
    table(
      w,
      "roomActivity",
      ["rooms", "messages", "threads"],
      (a.rooms ?? []).map((r) => [r.name, r.messages, r.threads]),
    ),
    table(
      w,
      "people",
      ["person", "messages", "reactions"],
      (a.people ?? []).map((r) => [r.name ?? w("person"), r.messages, r.reactions]),
    ),
  ];
}
