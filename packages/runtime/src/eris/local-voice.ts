import type { Language } from "@endue-ai/bridge";
import { cloudVoiceOn } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import { h } from "../shell/dom";
import { type AckVoiceDeps, ackVoice } from "./ack";
import type { CloudEar } from "./cloud-ear";
import { type CloudVoiceHost, cloudVoices, player } from "./cloud-voice";
import { erisText } from "./copy";
import { speakAloud } from "./mouth";
import type { Speech, TalkLang } from "./talk";
import type { VoiceOutHost } from "./voice-out";

export interface VoiceStatus {
  version: string;
  ask: boolean;
  local: boolean;
  neverAsk: boolean;
  phase: "idle" | "downloading" | "ready" | "error";
  /** The model's size in bytes, and how much of it is on this computer. */
  size: number;
  received: number;
  /** Her voice, and the voices the local model offers (ADR 0618); absent from an older host. */
  voice?: string;
  voices?: string[];
}

export interface ErisVoiceHost {
  status(): Promise<VoiceStatus>;
  /** `local: true` downloads the model when it is not here; `local: false` stops that. */
  choose(version: string, change: { local?: boolean; neverAsk?: boolean }): Promise<VoiceStatus>;
  /** "Not now": the question comes back in the next run. */
  later(): Promise<VoiceStatus>;
  retry(): Promise<VoiceStatus>;
  warm?(): void;
  /** Keep `voice`, one of `voices`, as hers (ADR 0618). */
  pick?(voice: string): Promise<VoiceStatus>;
  /** `voice` says it in another voice than hers: a sample in Settings. */
  speak(text: string, lang: TalkLang, voice?: string): Speech;
  /** endue AI's ear and voice while signed in (ADR 0515), where the shell reaches them. */
  cloud?: CloudVoiceHost;
}

type Answer = "yes" | "later" | "never";

/** The languages the local voice speaks; she speaks the others in the system's voice (ADR 0493). */
const LOCAL: readonly Language[] = ["ko", "en"];
/** Whether the local voice has `lang`: only then is it offered and warmed. */
export const hasLocalVoice = (lang: Language) => LOCAL.includes(lang);
/** Load the local voice while the person speaks, where it has the language she will answer in. */
export function warmVoice(host: ErisVoiceHost | undefined, lang: Language) {
  if (hasLocalVoice(lang)) host?.warm?.();
}

/**
 * The question, asked as she says a reply aloud: the reply does not wait for it. Nothing is
 * downloaded before a yes (ADR 0457). Closing it is "Not now".
 */
export async function offerVoice(
  host: ErisVoiceHost,
  root: HTMLElement,
  lang: TalkLang,
  signal: AbortSignal,
) {
  if (!hasLocalVoice(lang)) return;
  const state = await host.status().catch(() => null);
  if (!state?.ask || signal.aborted || root.querySelector(".eris-voice-offer")) return;
  const tr = (key: Parameters<typeof erisText>[1]) => erisText(lang, key);
  const here = state.phase === "ready";
  const dialog = h("dialog", {
    class: "dialog eris-voice-offer",
    "aria-labelledby": "eris-voice-title",
    "aria-describedby": "eris-voice-hint",
  });
  const answer = await new Promise<Answer | null>((resolve) => {
    const finish = (answer: Answer | null) => {
      signal.removeEventListener("abort", abort);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(answer);
    };
    const abort = () => finish(null);
    const button = (key: Parameters<typeof erisText>[1], answer: Answer) =>
      h(
        "button",
        {
          type: "button",
          class: `btn ${answer === "yes" ? "btn-primary" : "btn-outline"}`,
          onClick: () => finish(answer),
        },
        tr(key),
      );
    dialog.append(
      h(
        "h2",
        { id: "eris-voice-title", class: "dialog-title" },
        tr(here ? "voice.offerReady" : "voice.offer"),
      ),
      h(
        "p",
        { id: "eris-voice-hint", class: "dialog-hint" },
        tr(here ? "voice.explainReady" : "voice.explain"),
      ),
      h(
        "div",
        { class: "dialog-actions" },
        button("voice.later", "later"),
        button(here ? "voice.useLocal" : "voice.download", "yes"),
      ),
      button("voice.never", "never"),
    );
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish("later");
    });
    dialog.addEventListener("keydown", (event) => event.stopPropagation());
    signal.addEventListener("abort", abort, { once: true });
    root.append(dialog);
    dialog.showModal();
  });
  if (!answer) return;
  const saved =
    answer === "later"
      ? host.later()
      : host.choose(state.version, answer === "yes" ? { local: true } : { neverAsk: true });
  await saved.catch(() => {});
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

/** Where the desk keeps that it told the person their voice goes to endue AI. */
const TOLD = "endue.eris.cloudVoiceTold";

/**
 * Her voice and ear on this desk: through endue AI while the mode's `eris.manner.cloudVoice` is on
 * and the shell reaches it (ADR 0515), else the desk's own. `eris` reads the current mode's Eris;
 * `tell` says once, the first time endue AI would hear her, that it does. Where the desk has its own
 * output (`out`), endue AI's clips play there, so the person can cut in over her (ADR 0610). A
 * reply that streams in is said as it comes (`queue`), and her acks are kept in `storage` (ADR 0611).
 */
export function erisVoices(
  host: ErisVoiceHost | undefined,
  eris: () => ModeEris | undefined,
  tell?: () => void,
  out?: VoiceOutHost,
  storage?: AckVoiceDeps["storage"],
) {
  const cloud = host?.cloud;
  let told = false;
  const once = () => {
    if (told || !tell || !cloud) return;
    told = true;
    void cloud.ready().then((ready) => {
      if (!ready) {
        told = false;
        return;
      }
      try {
        if (localStorage.getItem(TOLD)) return;
        localStorage.setItem(TOLD, "1");
      } catch {
        return;
      }
      tell();
    });
  };
  const on = () => {
    const now = eris();
    const yes = now ? cloudVoiceOn(now) : true;
    if (yes) once();
    return yes;
  };
  const ear: CloudEar | undefined = cloud ? { host: cloud, on } : undefined;
  const local = replyVoice(host);
  const voices = cloudVoices({ host: cloud, on, local, out });
  const acks = ackVoice({ host: cloud, on, local, play: player({ out }), storage });
  return { aloud: voices.reply, queue: voices.queue, acks, ear };
}
