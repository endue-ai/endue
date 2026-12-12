/**
 * Settings › Eris voice › Speaking first (ADR 0625): a switch per source of her feed, how many
 * lines she says first a day, and how long before a meeting she tells it. The keys are the desk's
 * own (`feed/settings.ts`); only the person changes them.
 */
import {
  DAILY_LIMIT,
  dailyLimit,
  LEAD_CHOICES,
  LIMIT_CHOICES,
  MEETING_LEAD,
  meetingLead,
  sourceKey,
  sourceOn,
} from "../feed/settings";
import { FEED_SOURCES, type FeedSource } from "../feed/types";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";

const TITLES: Record<FeedSource, [SettingsCopy, SettingsCopy]> = {
  calendar: ["erisFeedCalendar", "erisFeedCalendarHint"],
  mail: ["erisFeedMail", "erisFeedMailHint"],
  system: ["erisFeedSystem", "erisFeedSystemHint"],
  usage: ["erisFeedUsage", "erisFeedUsageHint"],
  traffic: ["erisFeedTraffic", "erisFeedTrafficHint"],
  fleet: ["erisFeedFleet", "erisFeedFleetHint"],
};

/** The group, and what stops it following changes made elsewhere. */
export function mountFeedSettings(
  settings: Pick<Settings, "get" | "set" | "onChange">,
  language: SettingsLanguage,
): { el: HTMLElement; dispose(): void } {
  const tr = (key: SettingsCopy, n?: number) =>
    settingsText(language, key).replace("{n}", String(n ?? ""));
  const row = (key: string, title: SettingsCopy, hint: SettingsCopy, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      control,
    );
  const switches = FEED_SOURCES.map((source) => {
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
    label: SettingsCopy,
    choices: readonly number[],
    text: (n: number) => string,
  ) => {
    const el = h(
      "select",
      {
        class: "input",
        "aria-label": tr(label),
        "data-key": key === DAILY_LIMIT ? "eris-feed-limit" : "eris-feed-lead",
        onChange: () => settings.set(key, Number(el.value)),
      },
      choices.map((n) => h("option", { value: String(n) }, text(n))),
    );
    return el;
  };
  const limit = select(DAILY_LIMIT, "erisFeedLimit", LIMIT_CHOICES, (n) =>
    n === 0 ? tr("erisFeedLimitOff") : String(n),
  );
  const lead = select(MEETING_LEAD, "erisFeedLead", LEAD_CHOICES, (n) => tr("erisMinutes", n));
  const show = () => {
    for (const s of switches) s.el.checked = sourceOn(settings, s.source);
    limit.value = String(dailyLimit(settings));
    lead.value = String(meetingLead(settings));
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
    ),
  );
  return { el, dispose: off };
}
