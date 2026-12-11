// The System page: the volume, the mute, light or dark, the power source, and the acts. It draws
// what the app hands it and hands back what the person does; restart, shut down and log out ask
// once more on the button itself before they run.

/** How long a "press again" button waits for the second press. */
export const CONFIRM_MS = 4000;
const ENDS = ["restart", "shut-down", "log-out"];

/** @typedef {(id: string, params?: Record<string, string | number>) => string} T */

/** Put the catalog's words on every `data-t` and `data-label` element. */
export function label(/** @type {Document} */ doc, /** @type {T} */ t) {
  for (const el of doc.querySelectorAll("[data-t]"))
    el.textContent = t(el.getAttribute("data-t") ?? "");
  for (const el of doc.querySelectorAll("[data-label]"))
    el.setAttribute("aria-label", t(el.getAttribute("data-label") ?? ""));
  doc.title = t("title");
}

/** The power source in words. @param {import("./system.js").State["power"]} power @param {T} t */
export function powerText(power, t) {
  if (!power) return "";
  if (!power.battery && power.charge === undefined) return t("power.adapter");
  const charge = power.charge ?? 0;
  if (power.charging) return t("power.charging", { charge });
  if (!power.battery) return t("power.full", { charge });
  return power.minutesLeft === undefined
    ? t("power.battery", { charge })
    : t("power.left", { charge, minutes: power.minutesLeft });
}

/**
 * @param {Document} doc
 * @param {(name: string, args?: Record<string, unknown>) => void} run
 * @param {T} t
 */
export function createView(doc, run, t) {
  const get = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const volume = /** @type {HTMLInputElement} */ (get("volume"));
  const value = get("volume-value");
  const muted = /** @type {HTMLInputElement} */ (get("muted"));
  volume.addEventListener("input", () => {
    value.textContent = volume.value;
  });
  volume.addEventListener("change", () => run("volume", { level: Number(volume.value) }));
  muted.addEventListener("change", () => run("mute", { muted: muted.checked }));
  for (const appearance of ["light", "dark"])
    get(appearance).addEventListener("click", () => run("appearance", { appearance }));
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const armed = new Map();
  for (const button of doc.querySelectorAll("[data-act]")) {
    const act = button.getAttribute("data-act") ?? "";
    button.addEventListener("click", () => {
      if (ENDS.includes(act) && !armed.has(act)) {
        button.textContent = t("act.again", { act: t(`act.${act}`) });
        armed.set(
          act,
          setTimeout(() => {
            armed.delete(act);
            button.textContent = t(`act.${act}`);
          }, CONFIRM_MS),
        );
        return;
      }
      clearTimeout(armed.get(act));
      armed.delete(act);
      button.textContent = t(`act.${act}`);
      run(act);
    });
  }
  return {
    /** @param {import("./system.js").State} state */
    show(state) {
      volume.value = String(state.volume);
      value.textContent = String(state.volume);
      muted.checked = state.muted;
      get("light").setAttribute("aria-pressed", String(state.appearance === "light"));
      get("dark").setAttribute("aria-pressed", String(state.appearance === "dark"));
      get("power").textContent = powerText(state.power, t);
    },
    /** @param {string} text */
    status(text) {
      get("status").textContent = text;
    },
  };
}
