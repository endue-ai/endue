/**
 * Settings › Eris voice (ADR 0603): one place for how Eris hears and answers. Listening and
 * learning her name again run the commands her figure defines where the desk hears her name
 * (`desk.eris.listen`, `desk.eris.relearn`), so the row and the rail's button are one switch; the
 * follow-up window (ADR 0601) and her earcons (ADR 0602) are the desk's own settings, read and
 * written here as everywhere else; her voice and hearing models' rows move here from General; the
 * approval level stays in General, one link away. Her HUD over other apps (ADR 0604) has its
 * switch here, and a row that puts it back at the top centre; whether she rests there as an island
 * (ADR 0832) is the switch after it. What she sees of the app in front
 * with each line (ADR 0615) has its switch and the apps kept out of it, as a group of its own; her
 * manner (ADR 0616), how she addresses the person, how much she says and whether she answers aloud
 * or in text only (ADR 0788), another. Speaking first
 * (ADR 0625) is the group of her feed's switches (`eris-feed.ts`); Briefing (ADR 0626) is how she
 * opens the day and closes it (`eris-briefing.ts`); Promises and timers (ADR 0650) lists what she
 * promised to say and cancels it (`eris-promises.ts`); Your phrases (ADR 0622) lists what she was
 * taught to run on a phrase (`eris-protocols.ts`); Progress (ADR 0670) is how she tells how far
 * along she is (`eris-progress.ts`); How Eris is doing (ADR 0666) is each measure against its
 * target and the switch that counts them (`eris-metrics.ts`); What Eris keeps (ADR 0667) lists
 * every store she keeps about the person, to open or erase (`eris-keeps.ts`); Voice check (ADR 0613)
 * learns the person's voice for spoken approvals (`eris-voice-check.ts`); Response time (ADR 0611)
 * shows how quickly she answered (`eris-latency.ts`). Your words (ADR 0696) are the names and
 * phrases she should hear as the person says them (`eris-words.ts`). What Eris needs (ADR 0643)
 * lists the system's permissions and what each one is for (`eris-needs.ts`). Only the person
 * changes these: an agent writes its own settings, never the desk's.
 */
import type { AppInfo } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import {
  ANSWERS_CHOICES,
  ERIS_ADDRESS,
  ERIS_ANSWERS,
  ERIS_CONTEXT,
  ERIS_CONTEXT_SKIP,
  ERIS_TALK,
  TALK_CHOICES,
} from "../core/defaults";
import { EARCONS_SETTING } from "../eris/earcons";
import { FOLLOW_UP_SETTING, followUpOf } from "../eris/follow";
import { HEY_SETTING, LISTEN, RELEARN } from "../eris/hey";
import { HUD_RESET, HUD_SETTING } from "../eris/hud";
import { ISLAND_SETTING } from "../eris/island";
import { VOICE_COMMAND } from "../eris/voice-print";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";
import { mountBriefingSettings } from "./eris-briefing";
import { mountFeedSettings } from "./eris-feed";
import { mountIslandSettings } from "./eris-islands";
import { mountKeepsSettings } from "./eris-keeps";
import { erisLatency } from "./eris-latency";
import { mountMetricsSettings } from "./eris-metrics";
import { mountNeedsSettings } from "./eris-needs";
import { mountProgressSettings } from "./eris-progress";
import { mountPromiseSettings } from "./eris-promises";
import { mountProtocolSettings } from "./eris-protocols";
import { mountThreadSettings } from "./eris-threads";
import { mountVoiceCheckSettings } from "./eris-voice-check";
import { mountWordSettings } from "./eris-words";
import { settingsLink } from "./link";
import type { SettingsSection } from "./panels";

/** The follow-up lengths offered, in seconds; 0 is off. */
export const FOLLOW_UP_CHOICES = [0, 5, 8, 15] as const;

export interface ErisVoiceOptions {
  settings: Settings;
  commands: Pick<Commands, "has" | "run">;
  language: SettingsLanguage;
  navigate(section: SettingsSection): void;
  /** Her voice and hearing models' rows, where this desk has them. */
  more?: HTMLElement[];
  /**
   * The apps the desk holds as the page opens: a feed source that is another app's is drawn only
   * while that app is installed (ADR 0828).
   */
  hub?: { readonly apps: readonly Pick<AppInfo, "id">[] };
}

export function mountErisVoiceSettings(options: ErisVoiceOptions): {
  el: HTMLElement;
  dispose(): void;
} {
  const { settings, commands, language } = options;
  const tr = (key: SettingsCopy, n?: number) =>
    settingsText(language, key).replace("{n}", String(n ?? ""));
  const row = (key: string, title: SettingsCopy, hint: SettingsCopy, control: HTMLElement) =>
    h(
      "div",
      { class: "settings-row", "data-setting": key },
      h("div", { class: "settings-row-label" }, h("span", {}, tr(title)), h("p", {}, tr(hint))),
      control,
    );
  const toggle = (key: string, title: SettingsCopy, on: boolean, flip: (on: boolean) => void) => {
    const el = h("input", {
      type: "checkbox",
      class: "desk-check",
      role: "switch",
      "aria-label": tr(title),
      "data-key": key,
      onChange: () => flip(el.checked),
    });
    el.checked = on;
    return el;
  };
  const rows: HTMLElement[] = [];
  // Where the desk hears her name: her figure defines the commands.
  if (commands.has(LISTEN)) {
    const listen = toggle(
      "eris-listen",
      "erisListen",
      settings.get<unknown>(HEY_SETTING) === true,
      (on) => {
        // The command asks for the microphone; the switch shows what came of it.
        if (on !== (settings.get<unknown>(HEY_SETTING) === true))
          void commands.run(LISTEN).catch(() => {});
      },
    );
    rows.push(row(HEY_SETTING, "erisListen", "erisListenHint", listen));
  }
  if (commands.has(RELEARN)) {
    const learn = h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "data-key": "eris-relearn",
        onClick: () => void commands.run(RELEARN).catch(() => {}),
      },
      tr("erisNameLearn"),
    );
    rows.push(row("eris-name", "erisName", "erisNameHint", learn));
  }
  const follow = h(
    "select",
    {
      class: "input",
      "aria-label": tr("erisFollowUp"),
      "data-key": "eris-follow-up",
      onChange: () => settings.set(FOLLOW_UP_SETTING, Number(follow.value)),
    },
    FOLLOW_UP_CHOICES.map((n) =>
      h("option", { value: String(n) }, n === 0 ? tr("erisFollowUpOff") : tr("erisSeconds", n)),
    ),
  );
  follow.value = String(followUpOf(settings.get<unknown>(FOLLOW_UP_SETTING)));
  rows.push(row(FOLLOW_UP_SETTING, "erisFollowUp", "erisFollowUpHint", follow));
  const sounds = toggle(
    "eris-earcons",
    "erisEarcons",
    settings.get<unknown>(EARCONS_SETTING) !== false,
    (on) => settings.set(EARCONS_SETTING, on),
  );
  rows.push(row(EARCONS_SETTING, "erisEarcons", "erisEarconsHint", sounds));
  const hud = toggle("eris-hud", "erisHud", settings.get<unknown>(HUD_SETTING) !== false, (on) =>
    settings.set(HUD_SETTING, on),
  );
  const hudRow = row(HUD_SETTING, "erisHud", "erisHudHint", hud);
  // Where the desk has a HUD: the shell puts it back at the top centre of its display.
  if (commands.has(HUD_RESET))
    hudRow.append(
      h(
        "button",
        {
          class: "btn btn-xs btn-outline",
          type: "button",
          "data-key": "eris-hud-reset",
          onClick: () => void commands.run(HUD_RESET).catch(() => {}),
        },
        tr("erisHudReset"),
      ),
    );
  rows.push(hudRow);
  // At rest she stays over other apps as a small island; a press on it opens the desk (ADR 0832).
  const island = toggle(
    "eris-island",
    "erisIsland",
    settings.get<unknown>(ISLAND_SETTING) !== false,
    (on) => settings.set(ISLAND_SETTING, on),
  );
  rows.push(row(ISLAND_SETTING, "erisIsland", "erisIslandHint", island));
  // What she reads of the app in front with each line, and the apps she never reads.
  const sees = toggle(
    "eris-context",
    "erisContext",
    settings.get<unknown>(ERIS_CONTEXT) !== false,
    (on) => settings.set(ERIS_CONTEXT, on),
  );
  const skipOf = () => {
    const value = settings.get<unknown>(ERIS_CONTEXT_SKIP);
    return typeof value === "string" ? value : "";
  };
  const skip = h("input", {
    type: "text",
    class: "input",
    placeholder: "com.example.Bank, Notes",
    "aria-label": tr("erisContextSkip"),
    "data-key": "eris-context-skip",
    onChange: () => {
      const apps = skip.value.split(",").map((app) => app.trim());
      settings.set(ERIS_CONTEXT_SKIP, apps.filter(Boolean).join(", "));
    },
  });
  skip.value = skipOf();
  const seen = [
    row(ERIS_CONTEXT, "erisContext", "erisContextHint", sees),
    row(ERIS_CONTEXT_SKIP, "erisContextSkip", "erisContextSkipHint", skip),
  ];
  // Her manner: how she addresses the person, and how much she says.
  const text = (key: string) => {
    const value = settings.get<unknown>(key);
    return typeof value === "string" ? value : "";
  };
  const address = h("input", {
    type: "text",
    class: "input",
    placeholder: tr("erisAddressExample"),
    "aria-label": tr("erisAddress"),
    "data-key": "eris-address",
    onChange: () => settings.set(ERIS_ADDRESS, address.value.trim()),
  });
  address.value = text(ERIS_ADDRESS);
  const talkOf = () => {
    const value = text(ERIS_TALK);
    return (TALK_CHOICES as readonly string[]).includes(value) ? value : "brief";
  };
  const talkNames = { brief: "erisTalkBrief", normal: "erisTalkNormal", chatty: "erisTalkChatty" };
  const talk = h(
    "select",
    {
      class: "input",
      "aria-label": tr("erisTalk"),
      "data-key": "eris-talk",
      onChange: () => settings.set(ERIS_TALK, talk.value),
    },
    TALK_CHOICES.map((choice) =>
      h("option", { value: choice }, tr(talkNames[choice] as SettingsCopy)),
    ),
  );
  talk.value = talkOf();
  // Aloud and on the screen, or on the screen only (ADR 0788).
  const answersOf = () => (text(ERIS_ANSWERS) === "text" ? "text" : "voice");
  const answerNames = { voice: "erisAnswersVoice", text: "erisAnswersText" } as const;
  const answers = h(
    "select",
    {
      class: "input",
      "aria-label": tr("erisAnswers"),
      "data-key": "eris-answers",
      onChange: () => settings.set(ERIS_ANSWERS, answers.value),
    },
    ANSWERS_CHOICES.map((choice) => h("option", { value: choice }, tr(answerNames[choice]))),
  );
  answers.value = answersOf();
  const manner = [
    row(ERIS_ADDRESS, "erisAddress", "erisAddressHint", address),
    row(ERIS_TALK, "erisTalk", "erisTalkHint", talk),
    row(ERIS_ANSWERS, "erisAnswers", "erisAnswersHint", answers),
  ];
  const approvals = settingsLink("general", tr("erisApprovalsLink"), (to) => options.navigate(to));
  // What changes elsewhere (the rail's button, the settings file) shows here at once.
  const off = settings.onChange((keys) => {
    if (keys.includes(FOLLOW_UP_SETTING))
      follow.value = String(followUpOf(settings.get<unknown>(FOLLOW_UP_SETTING)));
    if (keys.includes(EARCONS_SETTING))
      sounds.checked = settings.get<unknown>(EARCONS_SETTING) !== false;
    if (keys.includes(HUD_SETTING)) hud.checked = settings.get<unknown>(HUD_SETTING) !== false;
    if (keys.includes(ISLAND_SETTING))
      island.checked = settings.get<unknown>(ISLAND_SETTING) !== false;
    if (keys.includes(ERIS_CONTEXT)) sees.checked = settings.get<unknown>(ERIS_CONTEXT) !== false;
    if (keys.includes(ERIS_CONTEXT_SKIP)) skip.value = skipOf();
    if (keys.includes(ERIS_ADDRESS)) address.value = text(ERIS_ADDRESS);
    if (keys.includes(ERIS_TALK)) talk.value = talkOf();
    if (keys.includes(ERIS_ANSWERS)) answers.value = answersOf();
    const listen = el.querySelector<HTMLInputElement>('[data-key="eris-listen"]');
    if (keys.includes(HEY_SETTING) && listen)
      listen.checked = settings.get<unknown>(HEY_SETTING) === true;
  });
  // What she says before she is asked (ADR 0625).
  const feed = mountFeedSettings(settings, language, options.hub?.apps);
  // How she opens the day and closes it (ADR 0626).
  const briefing = mountBriefingSettings(settings, commands, language);
  // What she promised to say, and a Cancel for each (ADR 0650).
  const promises = mountPromiseSettings(commands, language);
  // What she runs on a phrase she was taught (ADR 0622).
  const phrases = mountProtocolSettings(settings, commands, language);
  // How she tells how far along she is (ADR 0670).
  const progress = mountProgressSettings(settings, language);
  // How strongly her work shows round the windows she uses (ADR 0767).
  const threads = mountThreadSettings(settings, language);
  // Whether the windows her work opens gather in islands (ADR 0800).
  const islands = mountIslandSettings(settings, language);
  // How she does, against her targets (ADR 0666).
  const metrics = mountMetricsSettings(settings, commands, language);
  // Everything she keeps about the person, to open or erase (ADR 0667).
  const keeps = mountKeepsSettings(commands, language);
  // Only the person's voice approves by voice (ADR 0613), where the desk can learn one.
  const voiceCheck = commands.has(VOICE_COMMAND)
    ? mountVoiceCheckSettings({ commands, language })
    : undefined;
  // The names and phrases she should hear as the person says them (ADR 0696).
  const words = mountWordSettings(settings, language);
  // The system's permissions she uses, where the desk can read them (ADR 0643).
  const needs = mountNeedsSettings(commands, language);
  const el = h(
    "div",
    { class: "settings-panel-body settings-eris" },
    h(
      "section",
      { class: "settings-group" },
      h("h3", {}, tr("voice")),
      h("div", { class: "settings-group-rows" }, rows),
    ),
    h(
      "section",
      { class: "settings-group" },
      h("h3", {}, tr("erisManner")),
      h("div", { class: "settings-group-rows" }, manner),
    ),
    h(
      "section",
      { class: "settings-group" },
      h("h3", {}, tr("erisSees")),
      h("div", { class: "settings-group-rows" }, seen),
    ),
    words.el,
    feed.el,
    briefing.el,
    promises.el,
    phrases.el,
    progress.el,
    threads.el,
    islands.el,
    metrics.el,
    keeps.el,
    ...(voiceCheck ? [voiceCheck.el] : []),
    ...(needs.el ? [needs.el] : []),
    ...(options.more ?? []),
    // How quickly she answered (ADR 0611).
    erisLatency(language),
    approvals,
  );
  return {
    el,
    dispose: () => {
      off();
      feed.dispose();
      briefing.dispose();
      promises.dispose();
      phrases.dispose();
      progress.dispose();
      threads.dispose();
      islands.dispose();
      metrics.dispose();
      keeps.dispose();
      voiceCheck?.dispose();
      words.dispose();
      needs.dispose();
    },
  };
}
