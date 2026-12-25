/**
 * Settings › Advanced: the models the desk takes on its own (ADR 0882), a group each. End of speech
 * (ADR 0880): the model that hears from how the person speaks whether they have finished. Memories
 * by meaning (ADR 0994): the one that finds what Eris remembers when it is said in other words,
 * which the desk takes once there is enough to find. A group says what the model is, how large and
 * where it comes from, and the licences it comes under, with their full texts behind a disclosure.
 * There is no Download: the group shows the download as it goes, and offers each next step: Stop it,
 * Retry one that failed, Turn off (the no; the file stays) and Turn on, and Remove model. All of it
 * runs through the model's command, so a desk without its download shows no group. It looks again
 * while a download runs.
 */
import type { Commands } from "../commands";
import { erisText } from "../eris/copy";
import { amountOf, megabytes } from "../eris/hearing-model";
import { inUse, type KeptModelAction, type KeptModelStatus } from "../eris/kept-model";
import { LINE_END_COMMAND } from "../eris/line-end-model";
import { MEANING_COMMAND } from "../eris/meaning-model";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";

type Key = Parameters<typeof erisText>[1];

export interface KeptModelGroup {
  /** The command that drives the model. */
  command: string;
  /** The group's name in the page, for a link to it. */
  setting: string;
  /** Where its own words are. */
  words: "lineEnd" | "meaning";
  /** What it says while the desk has had no use for the model yet. */
  waiting?: Key;
}

export const LINE_END: KeptModelGroup = {
  command: LINE_END_COMMAND,
  setting: "eris-line-end",
  words: "lineEnd",
};
export const MEANING: KeptModelGroup = {
  command: MEANING_COMMAND,
  setting: "eris-meaning",
  words: "meaning",
  waiting: "meaning.waiting",
};

/**
 * The notice's paragraphs, each one line: its lines are wrapped for a text file, which a narrow
 * window would break again mid-line. Its rules of `=` go; the words stay as they are.
 */
export function noticeParagraphs(notice: string): string[] {
  return notice
    .split("\n")
    .filter((line) => !/^=+$/.test(line.trim()))
    .join("\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean);
}
/** How often the group looks again while a download runs. */
const POLL_MS = 1500;

export function mountKeptModelSettings(options: {
  model: KeptModelGroup;
  commands: Pick<Commands, "run">;
  language: SettingsLanguage;
}): { el: HTMLElement; dispose(): void } {
  const { commands, language } = options;
  const { command, setting, words, waiting } = options.model;
  const tr = (key: Key, params?: Record<string, string | number>) =>
    erisText(language, key, params);
  const about = h("p", {});
  const licence = h("p", {}, tr(`${words}.licence`));
  const status = h("p", { role: "status", "data-key": `${setting}-status` });
  const amount = h("p", { hidden: true });
  const notice = h("div", {});
  const licences = h(
    "details",
    { class: "eris-model-notice" },
    h("summary", {}, tr("keptModel.licences")),
    notice,
  );
  const licencesRow = h(
    "div",
    { class: "settings-row eris-model-licences", hidden: true },
    licences,
  );
  const button = (action: KeptModelAction, key: Key) =>
    h(
      "button",
      { class: "btn btn-xs btn-outline", type: "button", hidden: true, "data-key": action },
      tr(key),
    );
  const buttons = {
    stop: button("stop", "voice.stop"),
    retry: button("retry", "voice.retry"),
    on: button("on", "keptModel.turnOn"),
    off: button("off", "keptModel.turnOff"),
    remove: button("remove", "voiceCheck.remove"),
  };
  const el = h(
    "section",
    { class: "settings-group", "data-setting": setting },
    h("h3", {}, tr(`${words}.group`)),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row" },
        h("div", { class: "settings-row-label" }, about, licence, status, amount),
        h("div", { class: "settings-row-actions" }, ...Object.values(buttons)),
      ),
      licencesRow,
    ),
  );
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  const show = (model: KeptModelStatus | null) => {
    const phase = model?.phase ?? "idle";
    if (model) about.textContent = tr(`${words}.about`, { size: megabytes(language)(model.size) });
    // Turned off before it came reads as off: the person said no, not that it is missing.
    const off = phase === "ready" || (phase === "idle" && model?.local === false);
    const waits = phase === "idle" && model?.undecided ? waiting : undefined;
    const said: Key = off ? `${words}.${inUse(model) ? "on" : "off"}` : `keptModel.${phase}`;
    status.textContent = tr(waits ?? said);
    amount.textContent = model ? amountOf(language, { ...model, ask: false }) : "";
    amount.hidden = buttons.stop.hidden = phase !== "downloading";
    if (model?.notice && notice.dataset.shown !== model.version) {
      notice.replaceChildren(...noticeParagraphs(model.notice).map((text) => h("p", {}, text)));
      notice.dataset.shown = model.version;
    }
    licencesRow.hidden = !model?.notice;
    buttons.retry.hidden = phase !== "error";
    buttons.on.hidden = !model || !off || inUse(model);
    buttons.off.hidden = !inUse(model);
    buttons.remove.hidden = phase !== "ready";
    return phase === "downloading";
  };
  const run = async (action: KeptModelAction) => {
    clearTimeout(timer);
    const current = ++sequence;
    for (const b of Object.values(buttons)) b.disabled = action !== "status";
    let again = false;
    try {
      const model = (await commands.run(command, { action })) as KeptModelStatus | null;
      if (disposed || current !== sequence) return;
      again = show(model);
    } catch {
      if (disposed || current !== sequence) return;
      status.textContent = tr("voice.saveError");
    }
    for (const b of Object.values(buttons)) b.disabled = false;
    if (again && !disposed) timer = setTimeout(() => void run("status"), POLL_MS);
  };
  for (const [action, b] of Object.entries(buttons))
    b.addEventListener("click", () => void run(action as KeptModelAction));
  void run("status");
  return {
    el,
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
