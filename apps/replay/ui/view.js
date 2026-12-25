// The replay's page (ADR 0831): draws the model `replay.js` makes and hands the person's presses
// back. The speeds are the kit's tabs, the steps the kit's rows, the boxes over the picture the
// act's outline and the text it hides.

import { showError, showStatus } from "@endue-ai/ui";

/**
 * @typedef {import("./replay.js").Model} Model
 * @typedef {{ play(): void, pause(): void, speed(n: number): void, step(n: number): void,
 *   mask(on: boolean): void, save(): void }} Acts
 * @typedef {(id: string, params?: Record<string, string | number>) => string} Say
 */

/** Put the words of `data-t` elements in, as the desk's language says them. */
export function label(/** @type {Document} */ doc, /** @type {Say} */ t) {
  for (const el of doc.querySelectorAll("[data-t]")) {
    el.textContent = t(/** @type {HTMLElement} */ (el).dataset.t ?? "");
  }
  for (const el of doc.querySelectorAll("[data-t-label]")) {
    el.setAttribute("aria-label", t(/** @type {HTMLElement} */ (el).dataset.tLabel ?? ""));
  }
  doc.title = t("title");
}

/**
 * @param {Document} doc
 * @param {Acts} acts
 * @param {Say} t
 */
export function createView(doc, acts, t) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const img = /** @type {HTMLImageElement} */ (pick("picture"));
  const mask = /** @type {HTMLInputElement} */ (pick("mask"));
  /** @type {Model | null} */
  let shown = null;

  pick("play").addEventListener("click", () => (shown?.playing ? acts.pause() : acts.play()));
  pick("save").addEventListener("click", () => acts.save());
  mask.addEventListener("change", () => acts.mask(mask.checked));
  for (const button of pick("speeds").querySelectorAll("button")) {
    button.addEventListener("click", () => acts.speed(Number(button.dataset.speed)));
  }
  pick("steps").addEventListener("click", (event) => {
    const row = /** @type {HTMLElement | null} */ (
      /** @type {HTMLElement} */ (event.target).closest("[data-step]")
    );
    if (row) acts.step(Number(row.dataset.step));
  });

  const box = (/** @type {string} */ kind, /** @type {import("./replay.js").Box} */ b) => {
    const el = doc.createElement("span");
    el.className = kind;
    el.style.left = `${b.x}%`;
    el.style.top = `${b.y}%`;
    el.style.width = `${b.width}%`;
    el.style.height = `${b.height}%`;
    return el;
  };

  return {
    show(/** @type {Model} */ model) {
      shown = model;
      pick("loading").hidden = model.state !== "loading";
      pick("empty").hidden = model.state !== "empty";
      pick("gone").hidden = model.state !== "gone";
      showError(pick("failed"), model.failure);
      const ready = model.state === "ready";
      pick("stage").hidden = !ready;
      pick("controls").hidden = !ready;
      pick("title").textContent = ready ? model.title : t("title");
      pick("meta").textContent = model.meta;
      if (!ready) return;
      if (model.picture && img.getAttribute("src") !== model.picture) img.src = model.picture;
      img.alt = model.alt;
      const boxes = [
        ...model.masks.map((b) => box("rp-mask", b)),
        ...(model.mark ? [box("rp-mark", model.mark)] : []),
      ];
      pick("boxes").replaceChildren(...boxes);
      for (const button of pick("speeds").querySelectorAll("button")) {
        button.setAttribute("aria-selected", String(Number(button.dataset.speed) === model.speed));
      }
      mask.checked = model.mask;
      pick("steps").replaceChildren(
        ...model.steps.map((step) => {
          const row = doc.createElement("button");
          row.type = "button";
          row.className = "desk-row";
          row.dataset.step = String(step.n);
          if (step.current) row.setAttribute("aria-current", "step");
          const what = doc.createElement("span");
          what.textContent = `${step.n}. ${step.action}`;
          const where = doc.createElement("span");
          where.className = "rp-step-app";
          where.textContent = step.failed ?? step.app;
          row.append(what, where);
          const item = doc.createElement("li");
          item.append(row);
          return item;
        }),
      );
      pick("played").style.width = `${model.played * 100}%`;
      const ticks = model.ticks.map((tick) => {
        const el = doc.createElement("span");
        el.className = "rp-tick";
        el.style.left = `${tick.at * 100}%`;
        return el;
      });
      pick("bar").replaceChildren(pick("played"), ...ticks);
      pick("play-label").textContent = t(model.playing ? "pause" : "play");
      pick("time").textContent = model.time;
      showStatus(pick("status"), model.status);
      /** @type {HTMLButtonElement} */ (pick("save")).disabled = model.saving;
    },
  };
}
