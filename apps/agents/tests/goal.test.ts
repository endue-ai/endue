import { describe, expect, it } from "vitest";
import { createGoalFlow, type GoalState } from "../ui/goal.js";
import { mount, settle } from "./harness";

const STUDIO = { permission: "studio:manage" };
const tick = () => new Promise((done) => setTimeout(done, 0));

type Job = {
  id: string;
  goal: string;
  status: "queued" | "working" | "done" | "failed" | "canceled";
  ahead: number;
  seen: boolean;
  step?: number;
  definitionId?: string;
  error?: { code: "limit" | "unavailable" | "invalid" | "expired"; resetsAt?: string };
};

const definition = (status: "draft" | "approved" | "declined" = "draft") => ({
  id: "gdf_1",
  goal: "Collect tech news each week",
  status,
  expiresAt: "2099-01-01T00:00:00Z",
  name: "Newsie",
  description: "Sums up the week's tech news",
  role: "Tech news",
  instructions: "Collect, then summarise with sources.",
  language: "en" as const,
  toolGroups: ["web_fetch", "browser"],
  skills: [{ name: "news-digest" }],
  connections: [{ id: "conn_gmail", name: "Gmail", type: "gmail" }],
  autonomy: { objective: "Tech news", maxChildren: 3, minimumIntervalMinutes: 60 },
  ...(status === "approved" ? { agentId: "ag_newsie" } : {}),
});

/** A studio API whose drafts move as `steps` says, recording every call. */
function fakeStudio(steps: Job[], over: Partial<Record<string, unknown>> = {}) {
  const calls: [string, ...unknown[]][] = [];
  let at = 0;
  const goals = {
    jobs: async () => (calls.push(["jobs"]), { offered: true, jobs: [] as Job[] }),
    draft: async (goal: string, language: string, retryOf?: string) => {
      calls.push(["draft", goal, language, retryOf]);
      return { job: steps[0], refused: undefined };
    },
    job: async (id: string) => {
      calls.push(["job", id]);
      at = Math.min(at + 1, steps.length - 1);
      return steps[at];
    },
    cancel: async (id: string) => (
      calls.push(["cancel", id]), { ...steps[at], status: "canceled" }
    ),
    ack: async (id: string) => (calls.push(["ack", id]), { ...steps[at], seen: true }),
    definition: async (id: string) => (calls.push(["definition", id]), definition()),
    decide: async (id: string, approve: boolean) => {
      calls.push(["decide", id, approve]);
      return definition(approve ? "approved" : "declined");
    },
    ...over,
  };
  return { studio: { goals } as never, calls };
}

const job = (over: Partial<Job>): Job => ({
  id: "gdj_1",
  goal: "Collect tech news each week",
  status: "queued",
  ahead: 1,
  seen: false,
  ...over,
});

describe("Start with a goal (ADR 0749)", () => {
  it("drafts_follows_reviews_and_approves_which_opens_the_agent", async () => {
    const opened: string[] = [];
    const seen: GoalState[] = [];
    const { studio, calls } = fakeStudio([
      job({}),
      job({ status: "working", step: 2, ahead: 0 }),
      job({ status: "done", definitionId: "gdf_1", ahead: 0 }),
    ]);
    const flow = createGoalFlow({
      studio,
      open: (id) => opened.push(id),
      changed: (s) => seen.push(s),
      locale: () => "ko",
      wait: async () => {},
    });
    flow.type("  Collect tech news each week ");
    await flow.start();
    expect(seen.map((s) => s.phase)).toEqual(["sending", "queued", "working", "loading", "review"]);
    expect(seen[1]?.job?.ahead).toBe(1);
    expect(seen[2]?.job?.step).toBe(2);
    expect(flow.state.draft?.name).toBe("Newsie");
    await tick();
    expect(calls).toEqual([
      ["draft", "Collect tech news each week", "ko", undefined],
      ["job", "gdj_1"],
      ["job", "gdj_1"],
      ["definition", "gdf_1"],
      ["ack", "gdj_1"],
    ]);
    await flow.approve();
    expect(calls.at(-1)).toEqual(["decide", "gdf_1", true]);
    expect(opened).toEqual(["ag_newsie"]);
    expect(flow.state).toMatchObject({ phase: "idle", goal: "", draft: undefined });
  });

  it("a_failed_draft_says_why_and_retries_and_undo_keeps_the_goal", async () => {
    const { studio, calls } = fakeStudio([
      job({ status: "failed", error: { code: "unavailable" } }),
    ]);
    const flow = createGoalFlow({ studio, open: () => {}, wait: async () => {} });
    flow.type("Plan my week");
    await flow.start();
    expect(flow.state.phase).toBe("failed");
    expect(calls.at(-1)).toEqual(["ack", "gdj_1"]);
    await flow.start(true);
    expect(calls.at(-2)).toEqual(["draft", "Plan my week", "en", "gdj_1"]);
    const reviewing = fakeStudio([job({ status: "done", definitionId: "gdf_1" })]);
    const again = createGoalFlow({
      studio: reviewing.studio,
      open: () => {},
      wait: async () => {},
    });
    again.type("Collect tech news each week");
    await again.start();
    again.undo();
    await tick();
    expect(reviewing.calls.at(-1)).toEqual(["decide", "gdf_1", false]);
    expect(again.state).toMatchObject({
      phase: "idle",
      goal: "Collect tech news each week",
      draft: undefined,
    });
  });

  it("a_full_queue_says_so_and_a_waiting_draft_is_canceled", async () => {
    const full = fakeStudio([], { draft: async () => ({ job: undefined, refused: "queue_full" }) });
    const refused = createGoalFlow({ studio: full.studio, open: () => {}, wait: async () => {} });
    refused.type("Plan my week");
    await refused.start();
    expect(refused.state).toMatchObject({ phase: "idle", refused: "queue_full" });

    let release = () => {};
    const { studio, calls } = fakeStudio([job({}), job({})]);
    const flow = createGoalFlow({
      studio,
      open: () => {},
      wait: () => new Promise<void>((done) => (release = done)),
    });
    flow.type("Plan my week");
    const running = flow.start();
    await tick();
    expect(flow.state.phase).toBe("queued");
    await flow.cancel();
    release();
    await running;
    expect(calls.at(-1)).toEqual(["cancel", "gdj_1"]);
    expect(flow.state).toMatchObject({ phase: "idle", job: undefined });
  });

  it("new_agent_offers_the_goal_only_when_endue_ai_does_and_approving_opens_it", async () => {
    const off = await mount({
      studio: { "studio.goals.jobs": () => ({ offered: false, jobs: [] }) },
    });
    off.app.create();
    await settle(off.host);
    expect(off.create().goal.offered).toBe(false);

    const done = { ...job({ status: "done", definitionId: "gdf_1" }), seen: true };
    const { app, host, create, last, params } = await mount({
      studio: {
        "studio.goals.jobs": () => ({ offered: true, jobs: [] }),
        "studio.goals.draft": () => ({ job: done }),
        "studio.goals.definition": () => ({ definition: definition() }),
        "studio.goals.decide": () => ({ definition: definition("approved") }),
      },
    });
    app.create();
    await settle(host);
    expect(create().goal.offered).toBe(true);
    app.flow.mode("goal");
    app.goals.type("Collect tech news each week");
    await app.goals.start();
    await settle(host);
    expect(create().goal.phase).toBe("review");
    expect(params("studio.goals.draft")).toEqual([
      { goal: "Collect tech news each week", language: "en", scope: STUDIO },
    ]);
    await app.goals.approve();
    await settle(host);
    expect(params("studio.goals.decide")).toEqual([
      { definitionId: "gdf_1", approve: true, scope: STUDIO },
    ]);
    expect(last().route).toMatchObject({ page: "studio", key: "endue:ag_newsie" });
  });
});
