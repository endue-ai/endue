// @vitest-environment jsdom
// How far Eris is with a draft: three stages, and the one it stopped at when it failed.
import { beforeEach, expect, it } from "vitest";
import type { GoalState } from "../ui/goal.js";
import { createGoalView } from "../ui/view-goal.js";
import "./english";

beforeEach(() => {
  document.body.innerHTML = `<div id="goal-ask"><textarea id="goal-text"></textarea><button id="goal-go"></button></div>
    <div id="goal-status"></div><section id="goal-review"></section>`;
});

const none = () => {};
const actions = new Proxy({}, { get: () => none }) as Parameters<typeof createGoalView>[1];
const show = (over: object) => {
  createGoalView(document, actions).show({ phase: "idle", goal: "A goal", ...over } as GoalState);
  return [...document.querySelectorAll(".desk-stage")].map((stage) => [
    stage.classList.contains("is-done")
      ? "done"
      : stage.classList.contains("is-failed")
        ? "failed"
        : (stage.getAttribute("aria-current") ?? "ahead"),
    stage.querySelector("desk-icon")?.getAttribute("name") ??
      stage.querySelector(".desk-stage-mark")?.textContent,
  ]);
};
const job = (over: object) => ({ id: "j", status: "working", ahead: 0, ...over });

it("shows what is behind, the stage it is at and what is ahead, and says it in words", () => {
  expect(show({ phase: "working", job: job({ step: 2 }) })).toEqual([
    ["done", "check"],
    ["step", "2"],
    ["ahead", "3"],
  ]);
  expect(document.querySelector("#goal-status .sr-only")?.textContent).toMatch(/^Step 2 of 3 · /);
});

it("stays within its three stages, whatever the job says", () => {
  expect(show({ phase: "working", job: job({ step: 9 }) }).at(-1)).toEqual(["step", "3"]);
  expect(show({ phase: "working", job: job({ step: 0 }) })[0]).toEqual(["step", "1"]);
  expect(show({ phase: "loading", job: job({}) }).at(-1)).toEqual(["step", "3"]);
});

it("marks the stage it failed at over why it failed, and none where that is not known", () => {
  const failed = { status: "failed", error: { code: "unavailable" } };
  expect(show({ phase: "failed", job: job({ ...failed, step: 2 }) })).toEqual([
    ["done", "check"],
    ["failed", "alert"],
    ["ahead", "3"],
  ]);
  expect(document.querySelector("[aria-current]")).toBeNull();
  expect(document.querySelector(".desk-stages + .desk-error-panel")).not.toBeNull();
  expect(show({ phase: "failed", job: job(failed) })).toEqual([]);
});
