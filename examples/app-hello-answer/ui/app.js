// The smallest page that answers. The parts are all in index.html, to copy; this only says the
// numbers: a control that moves changes the sentence, the numbers and the chart at once, with no
// button to press, and what the person set is kept in app state, so it survives a reload.
import { fillRange } from "@endue-ai/ui";

/** The interest of a month. */
const RATE = 0.035 / 12;
const YEARS = { least: 1, most: 10 };
const said = new Intl.NumberFormat("en");

/**
 * What is saved at the end of each year, with its interest.
 * @param {number} monthly
 * @param {number} years
 */
export const savedBy = (monthly, years) =>
  Array.from({ length: years }, (_, i) =>
    Math.round((monthly * ((1 + RATE) ** ((i + 1) * 12) - 1)) / RATE),
  );

/** @param {string} id @returns {any} the element of index.html */
const at = (id) => document.getElementById(id);

export const app = {
  /** @param {import("@endue-ai/app-sdk").AppContext} ctx */
  mount({ state }) {
    const plan = { monthly: 500, years: 3, done: /** @type {boolean[]} */ ([]) };
    Object.assign(plan, state.get());
    const [monthly, chart] = [at("monthly"), at("chart")];
    const ticks = /** @type {NodeListOf<HTMLInputElement>} */ (
      document.querySelectorAll(".desk-check")
    );
    chart.view = { type: "chart", options: { chart: "bar" } };

    const draw = () => {
      const saved = savedBy(plan.monthly, plan.years);
      const total = saved.at(-1) ?? 0;
      const paid = plan.monthly * plan.years * 12;
      const time = plan.years === 1 ? "a year" : `${plan.years} years`;
      at("lead").textContent =
        `Save ${said.format(plan.monthly)} a month and you have ${said.format(total)} in ${time}.`;
      at("monthly-said").textContent = said.format(plan.monthly);
      at("years").textContent = String(plan.years);
      at("paid").textContent = said.format(paid);
      at("interest").textContent = said.format(total - paid);
      at("fewer").disabled = plan.years === YEARS.least;
      at("more").disabled = plan.years === YEARS.most;
      chart.data = {
        entries: saved.map((value, i) => ({ id: `y${i + 1}`, title: `Year ${i + 1}`, value })),
      };
      chart.setAttribute("highlight", String(saved.length - 1));
    };
    /** @param {Partial<typeof plan>} change */
    const set = (change) => {
      Object.assign(plan, change);
      state.set(plan);
      draw();
    };

    monthly.value = String(plan.monthly);
    fillRange(monthly);
    monthly.addEventListener("input", () => set({ monthly: Number(monthly.value) }));
    at("fewer").addEventListener("click", () => set({ years: plan.years - 1 }));
    at("more").addEventListener("click", () => set({ years: plan.years + 1 }));
    ticks.forEach((tick, i) => {
      tick.checked = plan.done[i] ?? false;
      tick.addEventListener("change", () => set({ done: [...ticks].map((each) => each.checked) }));
    });
    draw();
  },
};
