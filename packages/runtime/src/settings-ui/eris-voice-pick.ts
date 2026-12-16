/**
 * Her voice (ADR 0618): a row per voice the local model offers, its name and what it sounds like,
 * the one in use checked, and a Listen button that plays a short line in that voice. Choosing a row
 * keeps it through the host; listening changes nothing. A sample is spoken live by the local voice,
 * so Listen waits until it is ready; it speaks the desk's language where the local voice has it
 * (Korean, English) and English elsewhere. A host that offers no voices shows no list.
 */
import { erisText } from "../eris/copy";
import type { ErisVoiceHost, VoiceStatus } from "../eris/local-voice";
import type { Speech } from "../eris/talk";
import { h } from "../shell/dom";
import type { SettingsLanguage } from "./copy";

type Key = Parameters<typeof erisText>[1];

/** What each preset sounds like and its own language. */
const DESCRIBED: Record<string, Key> = {
  aiden: "voice.preset.aiden",
  ryan: "voice.preset.ryan",
  sohee: "voice.preset.sohee",
  vivian: "voice.preset.vivian",
  serena: "voice.preset.serena",
  uncle_fu: "voice.preset.uncleFu",
  dylan: "voice.preset.dylan",
  eric: "voice.preset.eric",
  ono_anna: "voice.preset.onoAnna",
};

/** "uncle_fu" as people read it: "Uncle Fu". */
const display = (voice: string) =>
  voice
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const SAMPLE_LANGUAGES = ["ko", "en"] as const;

export function voicePick(host: ErisVoiceHost, language: SettingsLanguage) {
  const tr = (key: Key) => erisText(language, key);
  // The languages the sample line is recorded in; English for the rest.
  const sampleLang = SAMPLE_LANGUAGES.find((lang) => lang === language) ?? "en";
  const list = h("div", { role: "radiogroup", "aria-label": tr("voice.pick") });
  const wait = h("p", { hidden: true }, tr("voice.listenWait"));
  const el = h(
    "div",
    { hidden: true, "data-key": "eris-voice-pick" },
    h("h4", {}, tr("voice.pick")),
    h("p", {}, tr("voice.pickExplain")),
    wait,
    list,
  );
  const radios = new Map<string, HTMLInputElement>();
  const listens: HTMLButtonElement[] = [];
  let offered = "";
  let playing: Speech | undefined;

  const row = (voice: string) => {
    const radio = h("input", {
      class: "desk-check",
      type: "radio",
      name: "eris-voice-name",
      value: voice,
    });
    radio.addEventListener("change", () => {
      if (radio.checked && host.pick) void host.pick(voice).then(show, () => {});
    });
    const listen = h(
      "button",
      {
        class: "btn btn-xs btn-outline",
        type: "button",
        "aria-label": `${tr("voice.listen")}: ${display(voice)}`,
      },
      tr("voice.listen"),
    );
    listen.addEventListener("click", () => {
      playing?.stop();
      playing = host.speak(erisText(sampleLang, "voice.sample"), sampleLang, voice);
      void playing.done.catch(() => {});
    });
    radios.set(voice, radio);
    listens.push(listen);
    const described = DESCRIBED[voice];
    return h(
      "div",
      { class: "settings-row", "data-voice": voice },
      h(
        "label",
        { class: "settings-row-label" },
        radio,
        " ",
        h("strong", {}, display(voice)),
        described ? h("span", {}, ` ${tr(described)}`) : "",
      ),
      listen,
    );
  };

  function show(status: VoiceStatus) {
    const voices = status.voices ?? [];
    el.hidden = voices.length === 0 || !host.pick;
    if (voices.join() !== offered) {
      offered = voices.join();
      radios.clear();
      listens.length = 0;
      list.replaceChildren(...voices.map(row));
    }
    const chosen = radios.get(status.voice ?? "");
    if (chosen) chosen.checked = true;
    const ready = status.local && status.phase === "ready";
    wait.hidden = ready;
    for (const listen of listens) listen.disabled = !ready;
  }

  return {
    el,
    show,
    dispose() {
      playing?.stop();
      playing = undefined;
    },
  };
}
