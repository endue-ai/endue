/**
 * Settings › Eris (ADR 0603, ADR 0945): how Eris hears and answers, what she does at work and what
 * she sees, as three of the section's four tabs (her brain is the fourth, `brain.ts`).
 *
 * Talk, under four headings. Listening: the switch and learning her name again run the commands
 * her figure defines where the desk hears her name (`desk.eris.listen`, `desk.eris.relearn`), so the
 * row and the rail's button are one switch; the follow-up window (ADR 0601), her earcons (ADR 0602),
 * her HUD over other apps (ADR 0604) and whether she rests there as an island (ADR 0832); her hearing
 * models' rows. Speaking: her manner (ADR 0616), how much she says and whether she answers aloud or
 * in text only (ADR 0788), how loud (ADR 0919), and when she speaks (ADR 0630). Speaking first and
 * briefing: her feed (ADR 0625, `eris-feed.ts`), how she opens the day and closes it (ADR 0626,
 * `eris-briefing.ts`) and what she promised to say (ADR 0650, `eris-promises.ts`). Words and phrases:
 * the names she should hear as the person says them (ADR 0696, `eris-words.ts`) and what she runs on
 * a phrase she was taught (ADR 0622, `eris-protocols.ts`).
 *
 * Work: how often she asks before acting (ADR 0464, `eris-approvals.ts`), her rules and limits in a
 * folder (ADR 0892, `eris-work.ts`), how she tells how far along she is (ADR 0670), how strongly her
 * work shows (ADR 0767) and whether the windows it opens gather in islands (ADR 0800).
 *
 * Privacy: what she reads of the app in front with each line (ADR 0615) and the apps kept out of it,
 * what was on screen (ADR 0852, `eris-seen.ts`), everything she keeps about the person (ADR 0667,
 * `eris-keeps.ts`), the system's permissions she uses (ADR 0643, `eris-needs.ts`) and the voice that
 * approves by voice (ADR 0613, `eris-voice-check.ts`).
 *
 * How she is doing (ADR 0666), her response time (ADR 0611) and her models for the end of speech (ADR
 * 0880) and for finding memories by their meaning (ADR 0994) are Settings › Advanced's
 * (`advanced.ts`). Only the person changes these: an agent writes its own settings, never the desk's.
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
  ERIS_VOLUME,
  TALK_CHOICES,
  VOLUME_CHOICES,
} from "../core/defaults";
import { EARCONS_SETTING } from "../eris/earcons";
import { FOLLOW_UP_SETTING, followUpOf } from "../eris/follow";
import { HEY_SETTING, LISTEN, RELEARN } from "../eris/hey";
import { HUD_SETTING } from "../eris/hud";
import { ISLAND_SETTING } from "../eris/island";
import { volumeOf } from "../eris/voice-level";
import { VOICE_COMMAND } from "../eris/voice-print";
import type { Settings } from "../settings";
import { h } from "../shell/dom";
import { type SettingsCopy, type SettingsLanguage, settingsText } from "./copy";
import { erisApprovals } from "./eris-approvals";
import { mountBriefingSettings } from "./eris-briefing";
import { mountFeedSettings } from "./eris-feed";
import { mountIslandSettings } from "./eris-islands";
import { mountKeepsSettings } from "./eris-keeps";
import { mountNeedsSettings } from "./eris-needs";
import { mountProgressSettings } from "./eris-progress";
import { mountPromiseSettings } from "./eris-promises";
import { mountProtocolSettings } from "./eris-protocols";
import { mountSeenSettings } from "./eris-seen";
import { mountThreadSettings } from "./eris-threads";
import { mountVoiceCheckSettings } from "./eris-voice-check";
import { mountWordSettings } from "./eris-words";
import { mountWorkSettings } from "./eris-work";

/** The follow-up lengths offered, in seconds; 0 is off. */
export const FOLLOW_UP_CHOICES = [0, 5, 8, 15] as const;

export interface ErisVoiceOptions {
  settings: Settings;
  commands: Pick<Commands, "has" | "run">;
  language: SettingsLanguage;
  /** When she speaks (the room as the core reads it) and her hearing models, where this desk has them. */
  speaks?: HTMLElement;
  hearing?: HTMLElement;
  /**
   * The apps the desk holds as the page opens: a feed source that is another app's is drawn only
   * while that app is installed (ADR 0828).
   */
  hub?: { readonly apps: readonly Pick<AppInfo, "id">[] };
}

/** The three tabs' panes, and what stops them following changes made elsewhere. */
export interface ErisPanes {
  talk: HTMLElement;
  work: HTMLElement;
  privacy: HTMLElement;
  dispose(): void;
}

export function mountErisVoiceSettings(options: ErisVoiceOptions): ErisPanes {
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
      class: "input desk-select",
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
  rows.push(row(HUD_SETTING, "erisHud", "erisHudHint", hud));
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
      class: "input desk-select",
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
      class: "input desk-select",
      "aria-label": tr("erisAnswers"),
      "data-key": "eris-answers",
      onChange: () => settings.set(ERIS_ANSWERS, answers.value),
    },
    ANSWERS_CHOICES.map((choice) => h("option", { value: choice }, tr(answerNames[choice]))),
  );
  answers.value = answersOf();
  // How loud her voice plays, loud unless chosen (ADR 0919).
  const volumeNames = {
    quiet: "erisVolumeQuiet",
    normal: "erisVolumeNormal",
    loud: "erisVolumeLoud",
  } as const;
  const volume = h(
    "select",
    {
      class: "input desk-select",
      "aria-label": tr("erisVolume"),
      "data-key": "eris-volume",
      onChange: () => settings.set(ERIS_VOLUME, volume.value),
    },
    VOLUME_CHOICES.map((choice) => h("option", { value: choice }, tr(volumeNames[choice]))),
  );
  volume.value = volumeOf(settings.get<unknown>(ERIS_VOLUME));
  const manner = [
    row(ERIS_ADDRESS, "erisAddress", "erisAddressHint", address),
    row(ERIS_TALK, "erisTalk", "erisTalkHint", talk),
    row(ERIS_ANSWERS, "erisAnswers", "erisAnswersHint", answers),
    row(ERIS_VOLUME, "erisVolume", "erisVolumeHint", volume),
  ];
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
    if (keys.includes(ERIS_VOLUME)) volume.value = volumeOf(settings.get<unknown>(ERIS_VOLUME));
    const listen = talkPane.querySelector<HTMLInputElement>('[data-key="eris-listen"]');
    if (keys.includes(HEY_SETTING) && listen)
      listen.checked = settings.get<unknown>(HEY_SETTING) === true;
  });
  // What was on screen, kept only once the person turns it on (ADR 0852).
  const screen = mountSeenSettings(settings, commands, language);
  // What she says before she is asked (ADR 0625).
  const feed = mountFeedSettings(settings, language, options.hub?.apps);
  // How she opens the day and closes it (ADR 0626).
  const briefing = mountBriefingSettings(settings, commands, language);
  // What she promised to say, and a Cancel for each (ADR 0650).
  const promises = mountPromiseSettings(commands, language);
  // What she runs on a phrase she was taught (ADR 0622).
  const phrases = mountProtocolSettings(settings, commands, language);
  // Her rules and limits in a folder (ADR 0892).
  const folder = mountWorkSettings(settings, language);
  // How she tells how far along she is (ADR 0670).
  const progress = mountProgressSettings(settings, language);
  // How strongly her work shows round the windows she uses (ADR 0767).
  const threads = mountThreadSettings(settings, language);
  // Whether the windows her work opens gather in islands (ADR 0800).
  const islands = mountIslandSettings(settings, language);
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
  const group = (title: SettingsCopy | null, children: HTMLElement[]) =>
    h(
      "section",
      { class: "settings-group" },
      title ? h("h3", {}, tr(title)) : null,
      h("div", { class: "settings-group-rows" }, children),
    );
  // A heading over the groups that belong together, so the long tab reads in one pass.
  const part = (title: SettingsCopy, ...groups: (HTMLElement | undefined)[]) =>
    h(
      "section",
      { class: "settings-part", "aria-label": tr(title) },
      h("h2", { class: "settings-part-title" }, tr(title)),
      groups,
    );
  const pane = (...children: (HTMLElement | null | undefined)[]) =>
    h("div", { class: "settings-panel-body settings-eris" }, children);
  const talkPane = pane(
    part("erisHearing", group(null, rows), options.hearing),
    part("erisSpeaking", group("erisManner", manner), options.speaks),
    part("erisFirst", feed.el, briefing.el, promises.el),
    part("erisWordsPhrases", words.el, phrases.el),
  );
  const work = pane(
    erisApprovals(settings, language),
    folder.el,
    progress.el,
    threads.el,
    islands.el,
  );
  const privacy = pane(group("erisSees", seen), screen.el, keeps.el, needs.el, voiceCheck?.el);
  return {
    talk: talkPane,
    work,
    privacy,
    dispose: () => {
      off();
      screen.dispose();
      feed.dispose();
      briefing.dispose();
      promises.dispose();
      phrases.dispose();
      folder.dispose();
      progress.dispose();
      threads.dispose();
      islands.dispose();
      keeps.dispose();
      voiceCheck?.dispose();
      words.dispose();
      needs.dispose();
    },
  };
}
