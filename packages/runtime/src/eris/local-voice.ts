import { h } from "../shell/dom";
import { erisText } from "./copy";
import { speakAloud } from "./mouth";
import type { Speech, TalkLang } from "./talk";

export interface VoiceStatus {
  version: string;
  ask: boolean;
  local: boolean;
  neverAsk: boolean;
  phase: "idle" | "downloading" | "ready" | "error";
}

export interface ErisVoiceHost {
  status(): Promise<VoiceStatus>;
  choose(version: string, change: { local?: boolean; neverAsk?: boolean }): Promise<VoiceStatus>;
  retry(): Promise<VoiceStatus>;
  warm?(): void;
  speak(text: string, lang: TalkLang): Speech;
}

/** A spoken request owns the prompt. Closing it normally chooses the system voice for this release. */
export async function offerVoice(
  host: ErisVoiceHost,
  root: HTMLElement,
  lang: TalkLang,
  signal: AbortSignal,
) {
  const state = await host.status().catch(() => null);
  if (!state?.ask || signal.aborted) return;
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(lang, key);
  const dialog = h("dialog", {
    class: "dialog eris-voice-offer",
    "aria-labelledby": "eris-voice-title",
    "aria-describedby": "eris-voice-hint",
  });
  const choice = await new Promise<{ local: boolean; neverAsk?: boolean } | null>((resolve) => {
    const finish = (answer: { local: boolean; neverAsk?: boolean } | null) => {
      signal.removeEventListener("abort", abort);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(answer);
    };
    const abort = () => finish(null);
    const button = (key: Parameters<typeof erisText>[1], local: boolean, neverAsk?: boolean) =>
      h(
        "button",
        {
          type: "button",
          class: `btn ${local ? "btn-primary" : "btn-outline"}`,
          onClick: () => finish(neverAsk ? { local, neverAsk } : { local }),
        },
        tr(key),
      );
    dialog.append(
      h("h2", { id: "eris-voice-title", class: "dialog-title" }, tr("voice.offer")),
      h("p", { id: "eris-voice-hint", class: "dialog-hint" }, tr("voice.explain")),
      h(
        "div",
        { class: "dialog-actions" },
        button("voice.useSystem", false),
        button("voice.useLocal", true),
      ),
      button("voice.never", false, true),
    );
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish({ local: false });
    });
    dialog.addEventListener("keydown", (event) => event.stopPropagation());
    signal.addEventListener("abort", abort, { once: true });
    root.append(dialog);
    dialog.showModal();
  });
  if (choice) await host.choose(state.version, choice).catch(() => {});
}

/** The native host already falls back to macOS speech. Hosts without native playback use Web Speech. */
export function replyVoice(host?: ErisVoiceHost) {
  if (!host) return speakAloud;
  return (text: string, lang: TalkLang): Speech => {
    let active: Speech | null = host.speak(text, lang);
    let stopped = false;
    const done = active.done.catch(() => {
      if (!stopped) active = speakAloud(text, lang);
      return active?.done.catch(() => {});
    });
    return {
      done,
      waitForEnd: true,
      stop() {
        stopped = true;
        active?.stop();
        active = null;
      },
    };
  };
}
