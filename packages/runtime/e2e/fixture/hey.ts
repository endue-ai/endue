// The shell fixture's wake engine (?hey=1, #1120): a wake capture the test wakes by hand, the
// captures in force for the rail's microphone, and a name already learned. Frames are silence.
import type { CaptureInForce, CaptureOptions, ShellBridge } from "../../src/bridge/types";

export interface HeyFake {
  /** Wake captures open now. */
  readonly live: number;
  /** Say her name to the wake capture open now. */
  wake(): void;
}

type Capture = NonNullable<ShellBridge["audio"]["capture"]>;

/** `bridge` with a wake engine over its microphone, and the handle the test drives it by. */
export function withHey(bridge: ShellBridge): { bridge: ShellBridge; fake: HeyFake } {
  const open = new Map<string, CaptureOptions | undefined>();
  const listeners = new Set<(captures: readonly CaptureInForce[]) => void>();
  let next = 0;
  const told = () => {
    const captures = [...open.keys()].map((captureId) => ({ captureId, caller: "desk" }));
    for (const listener of listeners) listener(captures);
  };
  const plain = bridge.audio.capture;
  const capture: Capture = async (onFrame, onEnded, options) => {
    if (!options?.wakeWord) {
      return plain ? plain(onFrame, onEnded, options) : null;
    }
    const captureId = `w${++next}`;
    open.set(captureId, options);
    told();
    return {
      captureId,
      async stop() {
        if (!open.delete(captureId)) return;
        options.onHeard?.("", true);
        told();
      },
    };
  };
  const fake: HeyFake = {
    get live() {
      return open.size;
    },
    wake() {
      const [last] = [...open.values()].slice(-1);
      last?.onWake?.(0.9);
    },
  };
  const audio: ShellBridge["audio"] = {
    ...bridge.audio,
    capture,
    captures(listener) {
      listeners.add(listener);
      listener([...open.keys()].map((captureId) => ({ captureId, caller: "desk" })));
      return () => listeners.delete(listener);
    },
    async stopCapture(captureId) {
      const options = open.get(captureId);
      if (!open.delete(captureId)) return;
      options?.onHeard?.("", true);
      told();
    },
    wake: { learn: async () => 3, forget: async () => {} },
  };
  return { bridge: { ...bridge, audio }, fake };
}
