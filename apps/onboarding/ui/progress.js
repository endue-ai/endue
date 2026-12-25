// The first run's progress along the top: five stages, the one in force marked, the ones behind it
// checked. A scene names its step; the arrival and the greeting name none, so the rail comes in with
// the first question.
import { t } from "./words.js";

export const STEPS = ["meet", "account", "desk", "task", "done"];

/** The step each scene belongs to. */
export const STEP_OF = {
  microphone: "meet",
  setup: "meet",
  hey: "meet",
  "sign-in": "account",
  desk: "desk",
  agents: "desk",
  task: "task",
  layout: "task",
  outro: "done",
};

/**
 * The rail in `root`, the design system's stages (docs/design/browse.md) labelled in the desk's
 * language: a stage behind has a check, the one in force its number in a thick edge. Returns the
 * function that marks a scene.
 */
export function progressRail(root) {
  root.classList.add("desk-stages");
  root.setAttribute("aria-label", t("progress.label"));
  const items = STEPS.map((step, i) => {
    const item = document.createElement("li");
    item.className = "desk-stage";
    item.dataset.step = step;
    const mark = document.createElement("span");
    mark.className = "desk-stage-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.dataset.n = String(i + 1);
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = t(`progress.${step}`);
    item.append(mark, label);
    return item;
  });
  root.replaceChildren(...items);
  return (/** @type {string} */ scene) => {
    const step = STEP_OF[scene];
    if (!step) return;
    root.hidden = false;
    const at = STEPS.indexOf(step);
    items.forEach((item, i) => {
      const done = i < at;
      item.classList.toggle("is-done", done);
      item.toggleAttribute("data-done", done);
      const mark = /** @type {HTMLElement} */ (item.firstElementChild);
      // A stage behind shows the set's check; the others their number (drawn from data-n).
      if (done && !mark.firstElementChild) mark.append(check());
      if (!done) mark.replaceChildren();
      if (i === at) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    });
  };
}

/** The check of the desk's icon set, at the stage mark's size. */
function check() {
  const icon = document.createElement("desk-icon");
  icon.setAttribute("name", "check");
  icon.setAttribute("size", "14");
  return icon;
}
