import { erisText } from "../eris/copy";
import type { ErisVoiceHost, VoiceStatus } from "../eris/local-voice";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";
import { voicePick } from "./eris-voice-pick";

/** Device preferences. Poll only while the General panel is visible. */
export function voiceSettings(host: ErisVoiceHost, language: SettingsLanguage) {
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(language, key);
  const gigabytes = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "gigabyte",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const title = tr("voice.title");
  const select = h(
    "select",
    { class: "input", "aria-label": title, "data-key": "eris-voice" },
    h("option", { value: "system" }, tr("voice.useSystem")),
    h("option", { value: "local" }, tr("voice.useLocal")),
  );
  const suppress = h("input", {
    class: "desk-check",
    type: "checkbox",
    "data-key": "eris-voice-never",
  });
  const status = h("p", { role: "status" });
  // Not in the status: a reader is not told how much has come every few seconds.
  const amount = h("p", { hidden: true, "data-key": "eris-voice-amount" });
  const button = (key: Parameters<typeof erisText>[1]) =>
    h("button", { class: "btn btn-xs btn-outline", type: "button", hidden: true }, tr(key));
  const retry = button("voice.retry");
  const download = button("voice.download");
  const stop = button("voice.stop");
  // Her voice, picked by listening (ADR 0618): below the local voice it plays through.
  const pick = voicePick(host, language);
  const row = h(
    "section",
    { class: "settings-group", "data-setting": "eris-voice" },
    h("h3", {}, title),
    h(
      "div",
      { class: "settings-group-rows" },
      h(
        "div",
        { class: "settings-row" },
        h("div", { class: "settings-row-label" }, h("p", {}, tr("voice.explain")), status, amount),
        select,
      ),
      h(
        "div",
        { class: "settings-row" },
        h("label", {}, suppress, " ", tr("voice.never")),
        retry,
        download,
        stop,
      ),
      pick.el,
    ),
  );
  let state: VoiceStatus | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let disposed = false;
  const controls = (disabled: boolean) => {
    select.disabled = disabled;
    suppress.disabled = disabled;
    for (const action of [retry, download, stop]) action.disabled = disabled;
  };
  const show = ({ phase, local, received, size }: VoiceStatus) => {
    status.textContent = tr(`voice.${phase}`);
    amount.textContent = erisText(language, "voice.amount", {
      done: gigabytes.format(received / 1e9),
      size: gigabytes.format(size / 1e9),
    });
    amount.hidden = stop.hidden = phase !== "downloading";
    retry.hidden = phase !== "error";
    // Chosen and cut short: the desk ended before it was here.
    download.hidden = !(phase === "idle" && local);
  };
  const sync = async (request: Promise<VoiceStatus>, busy = false) => {
    clearTimeout(timer);
    const current = ++sequence;
    if (busy) controls(true);
    try {
      const next = await request;
      if (disposed || current !== sequence) return;
      state = next;
      select.value = next.local ? "local" : "system";
      suppress.checked = next.neverAsk;
      show(next);
      pick.show(next);
      controls(false);
    } catch {
      if (disposed || current !== sequence) return;
      status.textContent = tr("voice.saveError");
      if (state) {
        select.value = state.local ? "local" : "system";
        suppress.checked = state.neverAsk;
      }
      controls(!state);
      retry.hidden = false;
      retry.disabled = false;
    }
    if (!disposed && current === sequence) timer = setTimeout(() => void sync(host.status()), 2500);
  };
  select.addEventListener("change", () => {
    if (state) void sync(host.choose(state.version, { local: select.value === "local" }), true);
  });
  suppress.addEventListener("change", () => {
    if (state) void sync(host.choose(state.version, { neverAsk: suppress.checked }), true);
  });
  for (const action of [retry, download])
    action.addEventListener("click", () => void sync(host.retry(), true));
  stop.addEventListener("click", () => {
    if (state) void sync(host.choose(state.version, { local: false }), true);
  });
  void sync(host.status(), true);
  return {
    el: row,
    dispose() {
      disposed = true;
      clearTimeout(timer);
      pick.dispose();
    },
  };
}
