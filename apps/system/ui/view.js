// The System page: the volume, the mute, the output device and what is playing, the microphone and
// how loud it hears, light or dark, the input source, Wi-Fi and Bluetooth, the brightness and do-not-disturb, the awake hold, the power
// source, and the acts. It draws
// what the app hands it and hands back what the person does; restart, shut down and log out ask
// once more on the button itself before they run.

import { showStatus } from "@endue-ai/ui";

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
  const brightness = /** @type {HTMLInputElement} */ (get("brightness"));
  brightness.addEventListener("input", () => {
    get("brightness-value").textContent = brightness.value;
  });
  brightness.addEventListener("change", () =>
    run("brightness", { level: Number(brightness.value) }),
  );
  for (const name of ["wifi", "bluetooth", "focus"]) {
    const box = /** @type {HTMLInputElement} */ (get(name));
    box.addEventListener("change", () => run(name, { on: box.checked }));
  }
  const mic = /** @type {HTMLInputElement} */ (get("mic-volume"));
  mic.addEventListener("input", () => {
    get("mic-volume-value").textContent = mic.value;
  });
  mic.addEventListener("change", () => run("mic-volume", { level: Number(mic.value) }));
  for (const name of ["output", "microphone", "input-source"]) {
    const select = /** @type {HTMLSelectElement} */ (get(name));
    select.addEventListener("change", () => run(name, { id: select.value }));
  }
  for (const button of doc.querySelectorAll("[data-media]"))
    button.addEventListener("click", () => run(button.getAttribute("data-media") ?? ""));
  for (const button of doc.querySelectorAll("[data-pane]"))
    button.addEventListener("click", () =>
      run("open-settings", { pane: button.getAttribute("data-pane") }),
    );
  get("keep-awake").addEventListener("click", () =>
    run("keep-awake", { reason: t("awake.byYou") }),
  );
  get("allow-sleep").addEventListener("click", () => run("allow-sleep"));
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
      // An unread power source leaves no heading on its own.
      /** @type {HTMLElement} */ (get("power").closest("section")).hidden = !state.power;
      showMore(doc, state, t);
      showChoices(doc, "output", state.outputs?.current, state.outputs?.devices);
      showChoices(doc, "microphone", state.microphones?.current, state.microphones?.devices);
      // A microphone with no level of its own leaves the slider off, at nothing.
      mic.disabled = state.inputVolume === undefined;
      mic.value = String(state.inputVolume ?? 0);
      get("mic-volume-value").textContent = String(state.inputVolume ?? "");
      showChoices(doc, "input-source", state.inputSources?.current, state.inputSources?.sources);
    },
    /** @param {import("@endue-ai/ui").Status} said */
    status(said) {
      showStatus(get("status"), said);
    },
  };
}

/**
 * Draw what ADR 0471 adds; what the state leaves out (unread, or no radios asked for) stays as it
 * was, and a control the system cannot read is off.
 * @param {Document} doc
 * @param {import("./system.js").State & Record<string, any>} state
 * @param {T} t
 */
export function showMore(doc, state, t) {
  const get = (/** @type {string} */ id) =>
    /** @type {HTMLInputElement} */ (doc.getElementById(id));
  get("brightness").disabled = state.brightness === undefined;
  if (state.brightness !== undefined) {
    get("brightness").value = String(state.brightness);
    get("brightness-value").textContent = String(state.brightness);
  }
  get("focus").disabled = state.focus === undefined;
  get("focus").checked = state.focus === true;
  get("awake").textContent = state.awake
    ? t("awake.held", { reason: state.awake.reason })
    : t("awake.none");
  get("allow-sleep").hidden = !state.awake;
  if (state.wifi !== undefined) {
    get("wifi").checked = state.wifi?.on === true;
    get("wifi-network").textContent = state.wifi?.network ?? "";
  }
  if (state.bluetooth !== undefined) {
    get("bluetooth").checked = state.bluetooth?.on === true;
    const list = get("bluetooth-devices");
    list.replaceChildren(
      ...(state.bluetooth?.devices ?? []).map((/** @type {any} */ device) => {
        const item = doc.createElement("li");
        item.textContent = device.connected
          ? t("radios.connected", { name: device.name })
          : device.name;
        return item;
      }),
    );
  }
}

/**
 * Fill the select `id` with the system's list (ADR 0660); one the system cannot list is off.
 * @param {Document} doc
 * @param {string} id
 * @param {string | undefined} current
 * @param {import("./system.js").Choice[] | undefined} list
 */
export function showChoices(doc, id, current, list) {
  const select = /** @type {HTMLSelectElement} */ (doc.getElementById(id));
  select.disabled = !list || list.length === 0;
  select.replaceChildren(
    ...(list ?? []).map((choice) => {
      const option = doc.createElement("option");
      option.value = choice.id;
      option.textContent = choice.name;
      option.selected = choice.id === current;
      return option;
    }),
  );
}
