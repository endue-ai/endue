import { erisText } from "../eris/copy";
import type { ErisVoiceHost, VoiceStatus } from "../eris/local-voice";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";

/** Device preferences. Poll only while the General panel is visible, including a transfer begun at startup. */
export function voiceSettings(host: ErisVoiceHost, language: SettingsLanguage) {
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(language, key);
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
  const retry = h("button", { class: "btn btn-xs btn-outline", type: "button" }, tr("voice.retry"));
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
        h("div", { class: "settings-row-label" }, h("p", {}, tr("voice.explain")), status),
        select,
      ),
      h("div", { class: "settings-row" }, h("label", {}, suppress, " ", tr("voice.never")), retry),
    ),
  );
  let state: VoiceStatus | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let disposed = false;
  const controls = (disabled: boolean) => {
    select.disabled = disabled;
    suppress.disabled = disabled;
    retry.disabled = disabled;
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
      status.textContent = tr(`voice.${next.phase}`);
      retry.hidden = next.phase !== "error";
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
  retry.addEventListener("click", () => void sync(host.retry(), true));
  retry.hidden = true;
  void sync(host.status(), true);
  return {
    el: row,
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
