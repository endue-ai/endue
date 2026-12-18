// The first run's progress along the top: five steps, the one in force marked, the ones behind it
// filled. A scene names its step; the arrival and the greeting name none, so the rail comes in with
// the first question.
import { t } from "./words.js";

export const STEPS = ["meet", "account", "desk", "task", "done"];

/** The step each scene belongs to. */
export const STEP_OF = {
  microphone: "meet",
  name: "meet",
  hey: "meet",
  "sign-in": "account",
  desk: "desk",
  agents: "desk",
  task: "task",
  layout: "task",
  outro: "done",
};

/** The rail in `root`, labelled in the desk's language. Returns the function that marks a scene. */
export function progressRail(root) {
  root.setAttribute("aria-label", t("progress.label"));
  const items = STEPS.map((step) => {
    const item = document.createElement("li");
    item.dataset.step = step;
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = t(`progress.${step}`);
    item.append(dot, label);
    return item;
  });
  root.replaceChildren(...items);
  return (/** @type {string} */ scene) => {
    const step = STEP_OF[scene];
    if (!step) return;
    root.hidden = false;
    const at = STEPS.indexOf(step);
    items.forEach((item, i) => {
      item.toggleAttribute("data-done", i < at);
      if (i === at) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    });
  };
}
