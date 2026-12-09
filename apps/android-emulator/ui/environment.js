import { Failure } from "./words.js";

// A preset is a set of form values. An empty field leaves that part of the device alone.
const networks = { full: "none", lte: "none", umts: "umts", edge: "edge", gprs: "gprs" };
export const builtins = [
  {
    name: "Low battery on EDGE",
    id: "lowBattery",
    values: { battery: "8", charging: "off", network: "edge" },
  },
  { name: "Large text in dark mode", id: "largeText", values: { appearance: "yes", font: "2.0" } },
  {
    name: "Charging on a fast connection",
    id: "fastCharging",
    values: { battery: "100", charging: "on", network: "full" },
  },
];

function number(value, min, max, what, integer = false) {
  const text = String(value).trim();
  const n = Number(text);
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ||
    n < min ||
    n > max ||
    (integer && !Number.isInteger(n))
  )
    throw new Failure(
      `error.${what}`,
      { min, max },
      `Enter a ${what === "battery" ? "battery level" : what} between ${min} and ${max}.`,
    );
  return String(n);
}

function choice(value, choices, what, label) {
  if (!choices.includes(value))
    throw new Failure(`error.listed.${what}`, {}, `Choose a listed ${label}.`);
  return value;
}

export function environmentSteps(values) {
  const steps = [];
  const add = (id, label, ...args) => steps.push({ id, label, args });
  const {
    battery = "",
    charging = "",
    network = "",
    latitude = "",
    longitude = "",
    appearance = "",
    font = "",
  } = values;
  if (battery !== "")
    add(
      "battery",
      "battery level",
      "emu",
      "power",
      "capacity",
      number(battery, 0, 100, "battery", true),
    );
  if (charging)
    add(
      "charger",
      "charger",
      "emu",
      "power",
      "ac",
      choice(charging, ["on", "off"], "charger", "charger state"),
    );
  if (network) {
    choice(network, Object.keys(networks), "network", "network");
    add("speed", "network speed", "emu", "network", "speed", network);
    add("delay", "network delay", "emu", "network", "delay", networks[network]);
  }
  if (latitude !== "" || longitude !== "") {
    const lat = number(latitude, -90, 90, "latitude");
    const lon = number(longitude, -180, 180, "longitude");
    add("location", "GPS location", "emu", "geo", "fix", lon, lat);
  }
  if (appearance)
    add(
      "appearance",
      "appearance",
      "shell",
      "cmd",
      "uimode",
      "night",
      choice(appearance, ["auto", "yes", "no"], "appearance", "appearance"),
    );
  if (font)
    add(
      "font",
      "font size",
      "shell",
      "settings",
      "put",
      "system",
      "font_scale",
      choice(font, ["1.0", "1.3", "1.5", "2.0"], "font", "font size"),
    );
  if (!steps.length)
    throw new Failure("error.noCondition", {}, "Choose at least one device condition.");
  return steps;
}

export function savedPresets(stored) {
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((p) => {
      if (typeof p?.name !== "string" || !p.name.trim() || p.name.length > 60) return false;
      try {
        return environmentSteps(p.values).length > 0;
      } catch {
        return false;
      }
    })
    .slice(0, 24);
}
