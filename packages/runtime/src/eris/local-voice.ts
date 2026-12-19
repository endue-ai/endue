/**
 * Her voice and ear on this desk (ADR 0773, ADR 0827): endue AI is her only voice. Every line of
 * hers, her acks with them, is said by endue AI while the mode allows it and endue AI speaks for her;
 * a line it does not say is soul text only, never the desk's own voice. The host's local and system
 * voices (`ErisVoiceHost`) say none of her lines.
 */
import { cloudVoiceOn } from "../modes/profiles";
import type { ModeEris } from "../modes/types";
import { type AckVoiceDeps, ackVoice } from "./ack";
import type { CloudEar } from "./cloud-ear";
import { type CloudVoiceHost, cloudVoices, player } from "./cloud-voice";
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

/**
 * The shell's voices: the local model and its consent (ADR 0457), the system's voice, her recorded
 * lines, and endue AI's ear and voice (`cloud`). Only `cloud` says her lines (ADR 0827).
 */
export interface ErisVoiceHost {
  status(): Promise<VoiceStatus>;
  /** `local: true` downloads the model when it is not here; `local: false` stops that. */
  choose(version: string, change: { local?: boolean; neverAsk?: boolean }): Promise<VoiceStatus>;
  /** "Not now": the question comes back in the next run. */
  later(): Promise<VoiceStatus>;
  retry(): Promise<VoiceStatus>;
  warm?(): void;
  /**
   * Her lines (`speak`) play through the desk's own output, so the person can cut in on them
   * (ADR 0759): each one it says then has `onCut`.
   */
  cuts?: boolean;
  /** Keep `voice`, one of `voices`, as hers (ADR 0618). */
  pick?(voice: string): Promise<VoiceStatus>;
  /** `voice` says it in another voice than hers: a sample in Settings. */
  speak(text: string, lang: TalkLang, voice?: string): Speech;
  /** Play one of her recorded lines by its clip's name (ADR 0697); fails when the shell has none. */
  recording?(key: string): Speech;
  /** endue AI's ear and voice while signed in (ADR 0515), where the shell reaches them. */
  cloud?: CloudVoiceHost;
}

/** Where the desk keeps that it told the person their voice goes to endue AI. */
const TOLD = "endue.eris.cloudVoiceTold";

/**
 * Her voice and ear on this desk: through endue AI while the mode's `eris.manner.cloudVoice` is on
 * and the shell reaches it (ADR 0515); otherwise she has no voice, and her lines are soul text only
 * (ADR 0827). `eris` reads the current mode's Eris; `tell` says once, the first time endue AI would
 * hear her, that it does. Where the desk has its own output (`out`), endue AI's clips play there, so
 * the person can cut in over her (ADR 0610). A reply that streams in is said as it comes (`queue`),
 * and her acks are kept in `storage` (ADR 0611).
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
  const voices = cloudVoices({ host: cloud, on, out });
  // Her ack and her answer come the same way: while endue AI rests, neither is said.
  const speaking = () => on() && !voices.resting();
  const acks = ackVoice({ host: cloud, on: speaking, play: player({ out }), storage });
  return { aloud: voices.reply, queue: voices.queue, acks, ear };
}
