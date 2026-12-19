/**
 * Settings › Eris voice › Speaking first (ADR 0625): a switch per source of her feed, how many
 * lines she says first a day, how long before a meeting she tells it, the pace's stretch and
 * night hour (ADR 0627), habits offered as routines (ADR 0628), whether she says what a line is
 * about on speakers, and the kinds the person told her not to bring up, each with an undo
 * (ADR 0629). The keys are the desk's own (`feed/settings.ts`, `feed/room.ts`, `feed/quiet.ts`);
 * only the person changes them. A source that is another app's has its switch only while that app
 * is installed, as the page opens; its setting keeps its value (ADR 0828).
 */
import type { AppInfo } from "@endue-ai/bridge";

import { QUIET, quietedOf, quietName, unquiet } from "../feed/quiet";
import { CONTENT_ON_SPEAKERS } from "../feed/room";
import {
  DAILY_LIMIT,
  dailyLimit,
  LEAD_CHOICES,
  LIMIT_CHOICES,
  MEETING_LEAD,
  meetingLead,
  NIGHT_CHOICES,
  PACE_NIGHT,
  PACE_STRETCH,
  paceNight,
  paceStretch,
  STRETCH_CHOICES,
  sourceKey,
  sourceOn,
} from "../feed/settings";
import { FEED_SOURCES, type SwitchSource } from "../feed/types";
import type { Settings } from "../settings";
import { h, render } from "../shell/dom";
import { icon } from "../shell/icons";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

const TITLES: Record<SwitchSource, [SettingsCopy, SettingsCopy]> = {
  calendar: ["erisFeedCalendar", "erisFeedCalendarHint"],
  mail: ["erisFeedMail", "erisFeedMailHint"],
  system: ["erisFeedSystem", "erisFeedSystemHint"],
  usage: ["erisFeedUsage", "erisFeedUsageHint"],
  traffic: ["erisFeedTraffic", "erisFeedTrafficHint"],
  fleet: ["erisFeedFleet", "erisFeedFleetHint"],
  pace: ["erisFeedPace", "erisFeedPaceHint"],
  habits: ["erisFeedHabits", "erisFeedHabitsHint"],
};

/** The sources another app gives, by that app's id. */
const FROM_APP: Partial<Record<SwitchSource, string>> = { traffic: "endue.traffic" };

const hhmm = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** The group, and what stops it following changes made elsewhere. */
export function mountFeedSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
  apps: readonly Pick<AppInfo, "id">[] = [],
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy, n?: number | string) =>
    settingsText(language, key)
      .replace("{n}", String(n ?? ""))
      .replace("{x}", String(n ?? ""));
  const row = (key: string, title: SettingsCopy, hint: SettingsCopy, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      control,
    );
  const installed = (source: SwitchSource) => {
    const app = FROM_APP[source];
    return app === undefined || apps.some((p) => p.id === app);
  };
  const switches = FEED_SOURCES.filter(installed).map((source) => {
    const [title, hint] = TITLES[source];
    const el = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": tr(title),
      "data-key": `eris-feed-${source}`,
      onChange: () => settings.set(sourceKey(source), el.checked),
    });
    el.checked = sourceOn(settings, source);
    return { source, el, row: row(sourceKey(source), title, hint, el) };
  });
  const select = (
    key: string,
    dataKey: string,
    label: SettingsCopy,
    choices: readonly (number | string)[],
    text: (choice: number | string) => string,
  ) => {
    const el = h(
      "select",
      {
        class: "input",
        "aria-label": tr(label),
        "data-key": dataKey,
        onChange: () =>
          settings.set(key, typeof choices[0] === "number" ? Number(el.value) : el.value),
      },
      choices.map((choice) => h("option", { value: String(choice) }, text(choice))),
    );
    return el;
  };
  const limit = select(DAILY_LIMIT, "eris-feed-limit", "erisFeedLimit", LIMIT_CHOICES, (n) =>
    n === 0 ? tr("erisFeedLimitOff") : String(n),
  );
  const lead = select(MEETING_LEAD, "eris-feed-lead", "erisFeedLead", LEAD_CHOICES, (n) =>
    tr("erisMinutes", Number(n)),
  );
  const stretch = select(
    PACE_STRETCH,
    "eris-feed-pace-stretch",
    "erisFeedPaceStretch",
    STRETCH_CHOICES,
    (n) => tr("erisMinutes", Number(n)),
  );
  const night = select(
    PACE_NIGHT,
    "eris-feed-pace-night",
    "erisFeedPaceNight",
    NIGHT_CHOICES,
    String,
  );
  const content = h("input", {
    type: "checkbox",
    class: "desk-check",
    role: "switch",
    "aria-label": tr("erisFeedContentOnSpeakers"),
    "data-key": "eris-feed-content-on-speakers",
    onChange: () => settings.set(CONTENT_ON_SPEAKERS, content.checked),
  });
  const quieted = h("ul", { class: "desk-chips" });
  const drawQuieted = () =>
    render(quieted, () => {
      const keys = quietedOf(settings);
      if (keys.length === 0) return [h("li", { class: "desk-muted" }, tr("erisFeedQuietNone"))];
      return keys.map((key) =>
        h(
          "li",
          { class: "desk-chip", "data-quiet": key },
          h("span", {}, quietName(language, key)),
          h(
            "button",
            {
              type: "button",
              class: "icon-button",
              "aria-label": tr("erisFeedQuietUndo", quietName(language, key)),
              onClick: () => unquiet(settings, key),
            },
            icon("close", 12),
          ),
        ),
      );
    });
  const show = () => {
    for (const s of switches) s.el.checked = sourceOn(settings, s.source);
    content.checked = settings.get<unknown>(CONTENT_ON_SPEAKERS) === true;
    drawQuieted();
    limit.value = String(dailyLimit(settings));
    lead.value = String(meetingLead(settings));
    stretch.value = String(paceStretch(settings));
    night.value = hhmm(paceNight(settings));
  };
  show();
  const off = settings.onChange((keys) => {
    if (keys.some((key) => key.startsWith("desk.eris.feed."))) show();
  });
  const el = h(
    "section",
    { class: "settings-group", "data-group": "eris-feed" },
    h("h3", {}, tr("erisFeed")),
    h(
      "div",
      { class: "settings-group-rows" },
      switches.map((s) => s.row),
      row(DAILY_LIMIT, "erisFeedLimit", "erisFeedLimitHint", limit),
      row(MEETING_LEAD, "erisFeedLead", "erisFeedLeadHint", lead),
      row(PACE_STRETCH, "erisFeedPaceStretch", "erisFeedPaceStretchHint", stretch),
      row(PACE_NIGHT, "erisFeedPaceNight", "erisFeedPaceNightHint", night),
      row(
        CONTENT_ON_SPEAKERS,
        "erisFeedContentOnSpeakers",
        "erisFeedContentOnSpeakersHint",
        content,
      ),
      row(QUIET, "erisFeedQuiet", "erisFeedQuietHint", quieted),
    ),
  );
  return { el, dispose: off };
}
