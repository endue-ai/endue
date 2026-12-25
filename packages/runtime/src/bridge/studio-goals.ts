/**
 * An agent drafted from a goal on the browser stub (ADR 0749; fixtures and the dev page, never
 * shipped), as the core's studio.goals.* answer: goal drafts offered, a draft queued (three at
 * most wait), moved one step on each time it is read until its agent is drafted, canceled or
 * marked shown, and the drafted agent approved, which makes it, or declined.
 */
import {
  StubError,
  type StubHandlers,
  type StudioGoalDefinition,
  type StudioGoalJob,
} from "@endue-ai/bridge";

const copy = <T>(value: T): T => structuredClone(value);

/** A name for the agent a goal drafts: its first words. */
const nameOf = (goal: string) =>
  goal
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
    .slice(0, 40);

export function goalHandlers(
  gate: (caller: string | undefined) => void,
  now: () => string,
  make: (name: string, role: string) => string,
): StubHandlers {
  const jobs: StudioGoalJob[] = [];
  const definitions: StudioGoalDefinition[] = [];
  const job = (id: string) => {
    const found = jobs.find((j) => j.id === id);
    if (!found) throw new StubError("not_found", "draft not found");
    return found;
  };
  const definition = (id: string) => {
    const found = definitions.find((d) => d.id === id);
    if (!found) throw new StubError("not_found", "definition not found");
    return found;
  };
  /** One step on: queued, steps 1 to 3, then done with its agent drafted. */
  const advance = (j: StudioGoalJob) => {
    if (j.status === "queued") Object.assign(j, { status: "working", step: 1, ahead: 0 });
    else if (j.status === "working" && (j.step ?? 1) < 3) j.step = (j.step ?? 1) + 1;
    else if (j.status === "working") {
      const id = `gdf_stub${definitions.length + 1}`;
      definitions.push({
        id,
        goal: j.goal,
        status: "draft",
        expiresAt: new Date(Date.parse(now()) + 86_400_000).toISOString(),
        name: nameOf(j.goal),
        description: `Drafted from: ${j.goal}`,
        role: j.goal,
        instructions: "Work toward the goal. Ask before sending or deleting anything.",
        language: "en",
        toolGroups: ["browser", "workspace"],
        skills: [{ name: "news-digest", description: "Sums up what it reads", version: "1.0.0" }],
        connections: [{ id: "conn_gmail", name: "Gmail", type: "gmail" }],
        autonomy: { objective: j.goal, maxChildren: 3, minimumIntervalMinutes: 60 },
      });
      Object.assign(j, { status: "done", definitionId: id });
      delete j.step;
    }
  };
  const waiting = () => jobs.filter((j) => j.status === "queued" || j.status === "working");

  return {
    "studio.goals.jobs": (_params, caller) => {
      gate(caller);
      return { offered: true, jobs: copy(jobs) };
    },
    "studio.goals.draft": ({ goal, retryOf }, caller) => {
      gate(caller);
      const text = goal.trim();
      if (!text) throw new StubError("invalid_params", "goal must be 1 to 2000 characters");
      if (waiting().length >= 3) return { refused: "queue_full" };
      const made: StudioGoalJob = {
        id: `gdj_stub${jobs.length + 1}`,
        goal: text,
        status: "queued",
        ahead: waiting().length,
        createdAt: now(),
        seen: false,
        ...(retryOf ? { retryOf } : {}),
      };
      jobs.unshift(made);
      return { job: copy(made) };
    },
    "studio.goals.job": ({ jobId }, caller) => {
      gate(caller);
      const found = job(jobId);
      advance(found);
      return { job: copy(found) };
    },
    "studio.goals.cancel": ({ jobId }, caller) => {
      gate(caller);
      const found = job(jobId);
      if (found.status === "queued" || found.status === "working") {
        found.status = "canceled";
        delete found.step;
      }
      return { job: copy(found) };
    },
    "studio.goals.ack": ({ jobId }, caller) => {
      gate(caller);
      const found = job(jobId);
      found.seen = true;
      return { job: copy(found) };
    },
    "studio.goals.definition": ({ definitionId }, caller) => {
      gate(caller);
      return { definition: copy(definition(definitionId)) };
    },
    "studio.goals.decide": ({ definitionId, approve }, caller) => {
      gate(caller);
      const found = definition(definitionId);
      if (found.status !== "draft") throw new StubError("already_exists", "already decided");
      if (approve)
        Object.assign(found, { status: "approved", agentId: make(found.name, found.role) });
      else found.status = "declined";
      return { definition: copy(found) };
    },
  };
}
