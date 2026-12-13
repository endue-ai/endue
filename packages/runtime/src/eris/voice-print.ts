/**
 * The person's voice for the voice check (ADR 0613). The speaker model comes to this computer only
 * after a yes in Settings (desk-voice, pinned by its hash), and the voice is learned from three
 * sayings, each a line she shows the person to read, sent to the core (audio.speaker.learn), which
 * keeps the model's embedding and never the audio. The check is on while a voice is learned:
 * learning turns it on, forgetting the voice (or removing the model, which forgets it too) turns it
 * off. Settings drives all of it through one command, `desk.eris.voice`, run by the desk only.
 */
import type { BridgeClient, Language } from "@endue-ai/bridge";
import type { ShellBridge } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { recordSaying } from "./wake-learn";

/** The person's voice on this computer (audio.speaker.*). */
export interface VoicePrint {
  /** Learn one saying (16 kHz LINEAR16); resolves with how many it is learned from, five at most. */
  learn(samples: Int16Array): Promise<number>;
  /** Whether a line is in the learned voice. */
  check(samples: Int16Array): Promise<{ same: boolean; score: number }>;
  forget(): Promise<void>;
}

export interface SpeakerModelStatus {
  version: string;
  /** The person said yes to this version. */
  local: boolean;
  phase: "idle" | "downloading" | "ready" | "error";
  /** The model's size in bytes, and how much of it is on this computer. */
  size: number;
  received: number;
}

/** The speaker model's download, on the shell's private command (ADR 0613). */
export interface SpeakerModelHost {
  status(): Promise<SpeakerModelStatus>;
  /** `true` is the yes, which downloads it; `false` takes it back and stops a download. */
  choose(version: string, local: boolean): Promise<SpeakerModelStatus>;
  retry(): Promise<SpeakerModelStatus>;
  remove(): Promise<SpeakerModelStatus>;
}

/** What Settings shows: the model, if this desk has one to offer, and the sayings learned. */
export interface VoiceState {
  model: SpeakerModelStatus | null;
  sayings: number;
  /** A learning runs now. */
  learning: boolean;
}

export type VoiceAction = "status" | "download" | "stop" | "retry" | "remove" | "learn" | "forget";

/** The command Settings runs with `{ action }`, answered with the `VoiceState` after it. */
export const VOICE_COMMAND = "desk.eris.voice";
/** The sayings a voice is learned from. */
export const SAYINGS = 3;
/** A saying runs eight seconds at most (20 ms frames). */
const LONGEST_FRAMES = 400;
/** The core's store key that holds the voice. */
const KEY = "audio.speaker";

/** The sayings learned now: 0 when none, null when the store cannot be read. */
export async function sayingsOf(core: Pick<BridgeClient, "call">): Promise<number | null> {
  try {
    const kept = await core.call("store.get", { key: KEY });
    const sayings = (kept.value as { sayings?: unknown } | undefined)?.sayings;
    return Array.isArray(sayings) ? sayings.length : 0;
  } catch {
    return null;
  }
}

export interface LearnVoiceDeps {
  capture: NonNullable<ShellBridge["audio"]["capture"]>;
  print: VoicePrint;
  /** Show saying `n` of three to read. */
  ask(n: number): void;
}

/** Learn the voice from three sayings; true once the core has them all. A refused one is asked
 * again, once. */
export async function learnVoice(deps: LearnVoiceDeps): Promise<boolean> {
  let learned = 0;
  let tries = 0;
  while (learned < SAYINGS && tries < SAYINGS + 1) {
    deps.ask(learned + 1);
    const saying = await recordSaying(deps.capture, LONGEST_FRAMES);
    if (!saying) return false;
    tries += 1;
    learned = await deps.print.learn(saying).catch(() => learned);
  }
  return learned >= SAYINGS;
}

type Ctx = Pick<ShellCtx, "bridge" | "runtime" | "store">;

/** Define `desk.eris.voice` where the desk can learn a voice; returns what undefines it. */
export function mountVoicePrint(ctx: Ctx, core: Pick<BridgeClient, "call">): () => void {
  const { capture, speaker: print } = ctx.bridge.audio ?? {};
  const host = ctx.bridge.speakerModel;
  if (!capture || !print || !host) return () => {};
  const lang = (): Language => ctx.store.get().lang;
  const say = (title: string) => ctx.runtime.notify({ caller: "desk", title, level: "info" });
  let learning = false;
  const state = async (model?: SpeakerModelStatus): Promise<VoiceState> => ({
    model: model ?? (await host.status().catch(() => null)),
    sayings: (await sayingsOf(core)) ?? 0,
    learning,
  });
  const forget = async () => {
    await print.forget();
  };
  const act = async (action: VoiceAction): Promise<VoiceState> => {
    const model = await host.status().catch(() => null);
    switch (action) {
      case "download":
        return state(model ? await host.choose(model.version, true) : undefined);
      case "stop":
        return state(model ? await host.choose(model.version, false) : undefined);
      case "retry":
        return state(await host.retry());
      case "remove":
        // A voice the desk cannot check any more would refuse every spoken number.
        await forget();
        return state(await host.remove());
      case "forget":
        await forget();
        return state(model ?? undefined);
      case "learn": {
        if (learning || model?.phase !== "ready") return state(model ?? undefined);
        learning = true;
        try {
          await forget();
          const learned = await learnVoice({
            capture,
            print,
            ask: (n) => say(erisText(lang(), "voiceCheck.say", { n, line: sentence(lang(), n) })),
          });
          say(erisText(lang(), learned ? "voiceCheck.learned" : "voiceCheck.unlearned"));
          if (!learned) await forget();
        } finally {
          learning = false;
        }
        return state(model);
      }
      default:
        return state(model ?? undefined);
    }
  };
  return ctx.runtime.commands.define(VOICE_COMMAND, {
    title: () => erisText(lang(), "voiceCheck.title"),
    owner: "desk",
    keywords: ["eris", "voice", "speaker", "approval", "에리스", "목소리", "승인"],
    run: (args, from) => {
      // Only the person's own desk: an app that may run commands never turns the check off.
      if (from.caller && from.caller !== "desk") throw new Error("the desk alone runs this");
      const action = (args as { action?: VoiceAction } | undefined)?.action ?? "status";
      return act(action);
    },
  });
}

/** The line she shows for saying `n`, in `lang`. */
function sentence(lang: Language, n: number): string {
  const key = n === 1 ? "voiceCheck.line1" : n === 2 ? "voiceCheck.line2" : "voiceCheck.line3";
  return erisText(lang, key);
}
