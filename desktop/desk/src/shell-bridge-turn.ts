// When the person's line has ended, over the core (ADR 0880): audio.turn.check with the line's
// last eight seconds as LINEAR16 in base64, as the runtime under the microphone's scope; and the
// download of the models the desk takes on its own, the line-end model (`model: "turn"`) and the one
// that finds memories by meaning (`model: "meaning"`, ADR 0994), on the shell's private `eris_voice`
// command, which only the main page may call, `keep` taking each (ADR 0882). Their status carries the
// model's licences in full.
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellBridge } from "@endue-ai/runtime";
import { MIC, pinnedModel } from "./shell-bridge-speaker";
import { pcmOf } from "./shell-bridge-wake";

type LineEndEar = NonNullable<ShellBridge["audio"]["lineEnd"]>;
type KeptHost = NonNullable<ShellBridge["lineEndModel"]>;
type KeptStatus = Awaited<ReturnType<KeptHost["status"]>>;
type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export function lineEndEar(core: BridgeClient): LineEndEar {
  return {
    async check(samples) {
      const { ended } = await core.call("audio.turn.check", { pcm: pcmOf(samples), scope: MIC });
      return ended;
    },
  };
}

export function keptModel(name: "turn" | "meaning", invoke?: Invoke): KeptHost {
  const model = pinnedModel<KeptStatus>(name, invoke);
  return { ...model, keep: () => model.call("keep") };
}
