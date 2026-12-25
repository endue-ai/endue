import { erisText } from "../eris/copy";
import {
  amountOf,
  type ErisHearingHost,
  type HearingStatus,
  megabytes,
} from "../eris/hearing-model";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";

/**
 * Eris's hearing model where the system has no recogniser, Windows and Linux (ADR 0546): whether
 * it is here, how much of a download has come, and Download, Stop download, Retry download and
 * Remove. The question's no is kept, so this row is where the person changes their mind. Polls
 * only while the General panel is shown.
 */
export function hearingSettings(host: ErisHearingHost, language: SettingsLanguage) {
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(language, key);
  const about = h("p", {});
  const status = h("p", { role: "status" });
  // Not in the status: a reader is not told how much has come every few seconds.
  const amount = h("p", { hidden: true, "data-key": "eris-hearing-amount" });
  const button = (key: Parameters<typeof erisText>[1]) =>
    h("button", { class: "btn btn-xs btn-outline", type: "button", hidden: true }, tr(key));
  const download = button("voice.download");
  const retry = button("voice.retry");
  const stop = button("voice.stop");
  const remove = button("hearing.remove");
  const actions = [download, retry, stop, remove];
  const row = h(
    "section",
    { class: "settings-group", "data-setting": "eris-hearing" },
    h("h3", {}, tr("hearing.title")),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row" },
        h("div", { class: "settings-row-label" }, about, status, amount),
        ...actions,
      ),
    ),
  );
  let state: HearingStatus | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let disposed = false;
  const show = (next: HearingStatus) => {
    const { phase } = next;
    about.textContent = erisText(language, "hearing.about", {
      size: megabytes(language)(next.size),
    });
    status.textContent = tr(`hearing.${phase}`);
    amount.textContent = amountOf(language, next);
    amount.hidden = stop.hidden = phase !== "downloading";
    download.hidden = phase !== "idle";
    retry.hidden = phase !== "error";
    remove.hidden = phase !== "ready";
  };
  const sync = async (request: Promise<HearingStatus>, busy = false) => {
    clearTimeout(timer);
    const current = ++sequence;
    if (busy) for (const action of actions) action.disabled = true;
    try {
      const next = await request;
      if (disposed || current !== sequence) return;
      state = next;
      show(next);
    } catch {
      if (disposed || current !== sequence) return;
      status.textContent = tr("voice.saveError");
    }
    for (const action of actions) action.disabled = false;
    if (!disposed && current === sequence) timer = setTimeout(() => void sync(host.status()), 2500);
  };
  download.addEventListener("click", () => {
    if (state) void sync(host.choose(state.version, true), true);
  });
  retry.addEventListener("click", () => void sync(host.retry(), true));
  // Stopping takes the yes back, as on her voice's row; Download says it again.
  stop.addEventListener("click", () => {
    if (state) void sync(host.choose(state.version, false), true);
  });
  remove.addEventListener("click", () => void sync(host.remove(), true));
  void sync(host.status(), true);
  return {
    el: row,
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
