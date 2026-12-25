// The person's voice over the core (#1284, ADR 0613): audio.speaker.learn and audio.speaker.check
// with a line as LINEAR16 in base64, and audio.speaker.forget, as the runtime under the
// microphone's scope; and the speaker model's download on the shell's private `eris_voice`
// command with `model: "speaker"`, which only the main page may call (`pinnedModel`, which the
// downloads of the line-end model and of memory's share).
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";
import { invoke as shell } from "./host";
import { pcmOf } from "./shell-bridge-wake";

type VoicePrint = NonNullable<ShellBridge["audio"]["speaker"]>;
type ModelHost = NonNullable<ShellBridge["speakerModel"]>;
type ModelStatus = Awaited<ReturnType<ModelHost["status"]>>;
type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/** The scope learning and checking a voice need. */
export const MIC = { permission: "audio:capture" } as const;

export function voicePrint(core: BridgeClient): VoicePrint {
  return {
    async learn(samples) {
      const { sayings } = await core.call("audio.speaker.learn", {
        pcm: pcmOf(samples),
        scope: MIC,
      });
      return sayings;
    },
    check: (samples) => core.call("audio.speaker.check", { pcm: pcmOf(samples), scope: MIC }),
    async forget() {
      await core.call("audio.speaker.forget", { scope: MIC });
    },
  };
}

export function nativeSpeakerModel(invoke: Invoke = shell): ModelHost {
  return pinnedModel("speaker", invoke);
}

/**
 * A model pinned to one file, on the shell's private `eris_voice` command: the speaker model
 * (`"speaker"`, ADR 0613), the line-end model (`"turn"`, ADR 0880) or memory's (`"meaning"`, ADR
 * 0994).
 */
export function pinnedModel<T extends ModelStatus = ModelStatus>(
  model: "speaker" | "turn" | "meaning",
  invoke: Invoke = shell,
) {
  const call = (action: string, args: Record<string, unknown> = {}) =>
    invoke<T>("eris_voice", { model, action, ...args });
  return {
    status: () => call("status"),
    choose: (version: string, local: boolean) => call("choose", { version, local }),
    retry: () => call("retry"),
    remove: () => call("remove"),
    /** Another of the model's actions, by name. */
    call,
  };
}
