/**
 * Settings › Eris voice › Briefing (ADR 0626): the morning briefing and the evening wrap-up, each
 * with its switch and time, a switch per part, the weather source and the place. The place is found
 * by name on Enter (`desk.briefing.find-place`, which asks for the network once) and saved here as
 * the person's choice; with none, Eris finds it herself while "Find it myself" is on (ADR 0903). The keys are the desk's own (`briefing/settings.ts`); only the person
 * changes them.
 */
import {
  kindKey,
  kindOn,
  minutesOf,
  PLACE,
  PLACE_AUTO,
  partKey,
  partOn,
  placeAuto,
  placeOf,
  sourceOf,
  timeKey,
  timeOf,
  WEATHER_SOURCE,
  WEATHER_SOURCES,
} from "../briefing/settings";
import { type BriefingKind, PARTS, type Part } from "../briefing/types";
import type { Commands } from "../commands";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

const FIND = "desk.briefing.find-place";
const KINDS: Record<BriefingKind, [SettingsCopy, SettingsCopy]> = {
  morning: ["erisBriefingMorning", "erisBriefingMorningHint"],
  evening: ["erisBriefingEvening", "erisBriefingEveningHint"],
};
const PART_TITLES: Record<Part, [SettingsCopy, SettingsCopy]> = {
  weather: ["erisBriefingWeather", "erisBriefingWeatherHint"],
  schedule: ["erisBriefingSchedule", "erisBriefingScheduleHint"],
  overnight: ["erisBriefingOvernight", "erisBriefingOvernightHint"],
  mail: ["erisBriefingMail", "erisBriefingMailHint"],
  waiting: ["erisBriefingWaiting", "erisBriefingWaitingHint"],
  tonight: ["erisBriefingTonight", "erisBriefingTonightHint"],
};

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The group, and what stops it following changes made elsewhere. */
export function mountBriefingSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  commands: Pick<Commands, "has" | "run">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy) => settingsText(language, key);
  const row = (key: string, title: SettingsCopy, hint: SettingsCopy, ...controls: HTMLElement[]) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      h("div", { class: "settings-declared-control" }, ...controls),
    );
  const toggle = (dataKey: string, label: SettingsCopy, flip: (on: boolean) => void) => {
    const el = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": tr(label),
      "data-key": dataKey,
      onChange: () => flip(el.checked),
    });
    return el;
  };

  const kinds = (["morning", "evening"] as const).map((kind) => {
    const [title, hint] = KINDS[kind];
    const on = toggle(`eris-briefing-${kind}`, title, (v) => settings.set(kindKey(kind), v));
    const time = h("input", {
      type: "time",
      class: "input",
      step: "300",
      "aria-label": tr(title),
      "data-key": `eris-briefing-${kind}-at`,
      onChange: () => {
        if (minutesOf(time.value) !== undefined) settings.set(timeKey(kind), time.value);
      },
    });
    return { kind, on, time, row: row(kindKey(kind), title, hint, time, on) };
  });
  const parts = PARTS.map((part) => {
    const [title, hint] = PART_TITLES[part];
    const el = toggle(`eris-briefing-${part}`, title, (v) => settings.set(partKey(part), v));
    return { part, el, row: row(partKey(part), title, hint, el) };
  });
  const source = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("erisBriefingSource"),
      "data-key": "eris-briefing-source",
      onChange: () => settings.set(WEATHER_SOURCE, source.value),
    },
    WEATHER_SOURCES.map((s) => h("option", { value: s }, tr("erisBriefingSourceMet"))),
  );

  const status = h("p", { "data-role": "place", "aria-live": "polite" });
  const place = h("input", {
    type: "text",
    class: "input",
    autocomplete: "off",
    placeholder: tr("erisBriefingPlaceExample"),
    "aria-label": tr("erisBriefingPlace"),
    "data-key": "eris-briefing-place",
    onKeydown: (event: KeyboardEvent) => {
      if (event.key === "Enter") void find(place.value);
    },
  });
  const said = () => {
    const now = placeOf(settings);
    const none = placeAuto(settings) ? "erisBriefingPlaceAutoNone" : "erisBriefingPlaceNone";
    status.textContent = now ? `${now.name} (${now.lat}, ${now.lon})` : tr(none);
  };
  const find = async (query: string) => {
    if (query.trim() === "" || !commands.has(FIND)) return;
    status.textContent = tr("erisBriefingPlaceFinding");
    const found = (await commands.run(FIND, { query: query.trim() }).catch(() => null)) as {
      name?: unknown;
    } | null;
    if (found && typeof found.name === "string") {
      settings.set(PLACE, found);
      said();
    } else status.textContent = tr("erisBriefingPlaceMissing");
  };
  const placeRow = h(
    "div",
    { class: "settings-row", "data-setting": PLACE },
    h(
      "div",
      { class: "settings-row-label" },
      h("span", {}, tr("erisBriefingPlace")),
      h("p", {}, tr("erisBriefingPlaceHint")),
      status,
    ),
    h("div", { class: "settings-declared-control" }, place),
  );

  const auto = toggle("eris-briefing-place-auto", "erisBriefingPlaceAuto", (v) =>
    settings.set(PLACE_AUTO, v),
  );

  const show = () => {
    for (const k of kinds) {
      k.on.checked = kindOn(settings, k.kind);
      k.time.value = hhmm(timeOf(settings, k.kind));
    }
    for (const p of parts) p.el.checked = partOn(settings, p.part);
    source.value = sourceOf(settings);
    auto.checked = placeAuto(settings);
    said();
  };
  show();
  const off = settings.onChange((keys) => {
    if (keys.some((key) => key.startsWith("desk.eris.briefing."))) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-briefing" },
    h("h3", {}, tr("erisBriefing")),
    h(
      "div",
      { class: "settings-group-rows" },
      kinds.map((k) => k.row),
      parts.map((p) => p.row),
      row(WEATHER_SOURCE, "erisBriefingSource", "erisBriefingSourceHint", source),
      placeRow,
      row(PLACE_AUTO, "erisBriefingPlaceAuto", "erisBriefingPlaceAutoHint", auto),
    ),
  );
  return { el, dispose: off };
}
