/**
 * Settings › Eris voice › Voice check (ADR 0613): only the person's voice approves, by voice, what
 * needs the number on the screen, and a voice told to be another's does not cut her off (ADR 0879). The group says what the speaker model is, how large and where it
 * comes from, and offers each next step: Download (the yes), Stop or Retry the download, Learn my
 * voice once the model is here (Eris shows three lines to read), Forget my voice, and Remove model.
 * The check is on while a voice is learned. All of it runs through `desk.eris.voice`, so a desk
 * that cannot learn a voice shows no group. It looks again while a download or a learning runs.
 */
import type { Commands } from "../commands";
import { erisText } from "../eris/copy";
import { amountOf, megabytes } from "../eris/hearing-model";
import { VOICE_COMMAND, type VoiceAction, type VoiceState } from "../eris/voice-print";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";

type Key = Parameters<typeof erisText>[1];
/** How often the group looks again while something runs. */
const POLL_MS = 1500;

export function mountVoiceCheckSettings(options: {
  commands: Pick<Commands, "run">;
  language: SettingsLanguage;
}): { el: HTMLElement; dispose(): void } {
  const { commands, language } = options;
  const tr = (key: Key, params?: Record<string, string | number>) =>
    erisText(language, key, params);
  const about = h("p", {});
  const status = h("p", { role: "status", "data-key": "eris-voice-check-status" });
  const amount = h("p", { hidden: true });
  const button = (action: VoiceAction, key: Key) =>
    h(
      "button",
      { class: "btn btn-xs btn-outline", type: "button", hidden: true, "data-key": action },
      tr(key),
    );
  const buttons = {
    download: button("download", "voice.download"),
    stop: button("stop", "voice.stop"),
    retry: button("retry", "voice.retry"),
    learn: button("learn", "voiceCheck.learn"),
    forget: button("forget", "voiceCheck.forget"),
    remove: button("remove", "voiceCheck.remove"),
  };
  const el = h(
    "section",
    { class: "settings-group", "data-setting": "eris-voice-check" },
    h("h3", {}, tr("voiceCheck.group")),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row" },
        h("div", { class: "settings-row-label" }, about, status, amount),
        h("div", { class: "settings-row-actions" }, ...Object.values(buttons)),
      ),
    ),
  );
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  const show = ({ model, sayings, learning }: VoiceState) => {
    const phase = model?.phase ?? "idle";
    if (model)
      about.textContent = tr("voiceCheck.about", { size: megabytes(language)(model.size) });
    status.textContent = learning
      ? tr("voiceCheck.learning")
      : phase !== "ready"
        ? tr(`voiceCheck.${phase}`)
        : sayings > 0
          ? tr("voiceCheck.on", { n: sayings })
          : tr("voiceCheck.off");
    amount.textContent = model ? amountOf(language, { ...model, ask: false }) : "";
    amount.hidden = buttons.stop.hidden = phase !== "downloading";
    buttons.download.hidden = !model || phase !== "idle";
    buttons.retry.hidden = phase !== "error";
    buttons.learn.hidden = phase !== "ready" || learning;
    buttons.forget.hidden = sayings === 0 || learning;
    buttons.remove.hidden = phase !== "ready" || learning;
    return phase === "downloading" || learning;
  };
  const run = async (action: VoiceAction) => {
    clearTimeout(timer);
    const current = ++sequence;
    for (const b of Object.values(buttons)) b.disabled = action !== "status";
    let again = false;
    try {
      const state = (await commands.run(VOICE_COMMAND, { action })) as VoiceState;
      if (disposed || current !== sequence) return;
      again = show(state);
    } catch {
      if (disposed || current !== sequence) return;
      status.textContent = tr("voice.saveError");
    }
    for (const b of Object.values(buttons)) b.disabled = false;
    if (again && !disposed) timer = setTimeout(() => void run("status"), POLL_MS);
  };
  for (const [action, b] of Object.entries(buttons))
    b.addEventListener("click", () => {
      // Learning waits for three sayings: the group says it runs meanwhile.
      if (action === "learn") status.textContent = tr("voiceCheck.learning");
      void run(action as VoiceAction);
    });
  void run("status");
  return {
    el,
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
