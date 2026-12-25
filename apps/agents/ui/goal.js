// "Start with a goal", without a DOM (ADR 0749): the web's third way to make an agent. Whether
// endue AI offers goal drafts is read when New agent opens (studio.goals.jobs), and a draft still
// waiting or running there is picked up. A goal is drafted (studio.goals.draft) and followed while
// it waits or Eris drafts it (studio.goals.job); a finished draft is read for review
// (studio.goals.definition) and marked shown (studio.goals.ack); approving it makes the agent,
// which opens in Studio, and Undo declines it and keeps the goal (studio.goals.decide).

import { language, wording } from "./say.js";

export const GOAL_MAX = 2000;
/** How often a waiting or running draft is read again. */
export const GOAL_POLL_MS = 1500;

/**
 * @typedef {import("./studio-api.js").StudioApi} StudioApi
 * @typedef {import("./studio-api.js").GoalJob} GoalJob
 * @typedef {import("./studio-api.js").GoalDefinition} GoalDefinition
 * @typedef {object} GoalState
 * @property {boolean | undefined} offered  whether endue AI offers goal drafts; undefined until read
 * @property {"idle" | "sending" | "queued" | "working" | "loading" | "review" | "approving" | "failed"} phase
 * @property {string} goal
 * @property {GoalJob | undefined} job
 * @property {GoalDefinition | undefined} draft
 * @property {"queue_full" | "rate_limited" | undefined} refused
 * @property {string | undefined} error
 * @property {unknown} [failure]  the error itself, while there is one
 */

/** Drafts are made in Korean or English: every other language asks for the English one. */
const DRAFT_LANGUAGES = /** @type {Record<string, "ko" | "en">} */ ({ ko: "ko" });
const draftLanguage = () => DRAFT_LANGUAGES[language()] ?? "en";
const sleep = (/** @type {number} */ ms) => new Promise((done) => setTimeout(done, ms));

/**
 * @param {object} options
 * @param {StudioApi} options.studio
 * @param {(agentId: string) => void} options.open  show the new agent in Studio
 * @param {(state: GoalState) => void} [options.changed]
 * @param {() => "ko" | "en"} [options.locale]
 * @param {(ms: number) => Promise<void>} [options.wait]
 */
export function createGoalFlow({
  studio,
  open,
  changed = () => {},
  locale = draftLanguage,
  wait = sleep,
}) {
  /** @type {GoalState} */
  const state = {
    offered: undefined,
    phase: "idle",
    goal: "",
    job: undefined,
    draft: undefined,
    refused: undefined,
    error: undefined,
  };
  /** Bumped by every new turn of the flow: an older follow stops. */
  let generation = 0;
  const emit = () => changed({ ...state });

  /** Read the drafted agent, then say its result was shown. */
  async function review(/** @type {GoalJob} */ job, /** @type {number} */ mine) {
    state.phase = "loading";
    emit();
    try {
      const draft = await studio.goals.definition(job.definitionId ?? "");
      if (mine !== generation) return;
      Object.assign(state, { draft, phase: "review", goal: draft.goal || state.goal });
      if (!job.seen) void studio.goals.ack(job.id).catch(() => {});
    } catch (error) {
      if (mine !== generation) return;
      Object.assign(state, { phase: "idle", error: wording(error), failure: error });
    }
    emit();
  }

  /** Follow a draft until it is done, failed or canceled. */
  async function follow(/** @type {GoalJob} */ first, /** @type {number} */ mine) {
    let job = first;
    for (;;) {
      if (mine !== generation) return;
      state.job = job;
      if (job.status === "done" && job.definitionId) return review(job, mine);
      if (job.status === "failed") {
        state.phase = "failed";
        emit();
        if (!job.seen) void studio.goals.ack(job.id).catch(() => {});
        return;
      }
      if (job.status === "canceled" || job.status === "done") {
        Object.assign(state, { phase: "idle", job: undefined });
        emit();
        return;
      }
      state.phase = job.status === "queued" ? "queued" : "working";
      emit();
      await wait(GOAL_POLL_MS);
      if (mine !== generation) return;
      try {
        job = await studio.goals.job(job.id);
      } catch (error) {
        if (mine !== generation) return;
        Object.assign(state, {
          phase: "idle",
          job: undefined,
          error: wording(error),
          failure: error,
        });
        emit();
        return;
      }
    }
  }

  return {
    get state() {
      return state;
    },
    /** Whether endue AI offers goal drafts; a draft still waiting or running is picked up. */
    async probe() {
      const mine = ++generation;
      try {
        const { offered, jobs } = await studio.goals.jobs();
        if (mine !== generation) return;
        state.offered = offered;
        const running = jobs.find((j) => j.status === "queued" || j.status === "working");
        if (running && state.phase === "idle") {
          state.goal = running.goal;
          void follow(running, mine);
          return;
        }
      } catch {
        if (mine !== generation) return;
        state.offered = false;
      }
      emit();
    },
    /** The goal as the person writes it; nothing is drawn again. */
    type(/** @type {string} */ goal) {
      state.goal = goal;
    },
    /** Draft an agent for the goal written, or retry the failed draft. */
    async start(/** @type {boolean} */ retry = false) {
      const goal = state.goal.trim().slice(0, GOAL_MAX);
      if (!goal || ["sending", "queued", "working", "loading", "approving"].includes(state.phase))
        return;
      const mine = ++generation;
      const retryOf = retry ? state.job?.id : undefined;
      Object.assign(state, {
        phase: "sending",
        refused: undefined,
        error: undefined,
        draft: undefined,
      });
      emit();
      try {
        const { job, refused } = await studio.goals.draft(goal, locale(), retryOf);
        if (mine !== generation) return;
        if (!job) {
          Object.assign(state, { phase: "idle", refused, job: undefined });
          emit();
          return;
        }
        await follow(job, mine);
      } catch (error) {
        if (mine !== generation) return;
        Object.assign(state, { phase: "idle", error: wording(error), failure: error });
        emit();
      }
    },
    /** Cancel the draft waiting or running; what it made is dropped. */
    async cancel() {
      const job = state.job;
      if (!job || (state.phase !== "queued" && state.phase !== "working")) return;
      generation++;
      try {
        await studio.goals.cancel(job.id);
        Object.assign(state, { phase: "idle", job: undefined });
      } catch (error) {
        Object.assign(state, { error: wording(error), failure: error });
      }
      emit();
    },
    /** Approve the draft, which makes the agent, then open it. */
    async approve() {
      const draft = state.draft;
      if (!draft || state.phase !== "review") return;
      state.phase = "approving";
      state.error = undefined;
      emit();
      try {
        const decided = await studio.goals.decide(draft.id, true);
        Object.assign(state, { draft: decided, phase: "review" });
        emit();
        if (decided.status === "approved" && decided.agentId) {
          Object.assign(state, { phase: "idle", draft: undefined, job: undefined, goal: "" });
          open(decided.agentId);
        }
      } catch (error) {
        Object.assign(state, { phase: "review", error: wording(error), failure: error });
        emit();
      }
    },
    /** Close the draft, declining it, and go back to the goal, which stays. */
    undo() {
      const draft = state.draft;
      if (draft?.status === "draft") void studio.goals.decide(draft.id, false).catch(() => {});
      generation++;
      Object.assign(state, {
        phase: "idle",
        draft: undefined,
        job: undefined,
        refused: undefined,
        error: undefined,
      });
      emit();
    },
  };
}

/** @typedef {ReturnType<typeof createGoalFlow>} GoalFlow */
