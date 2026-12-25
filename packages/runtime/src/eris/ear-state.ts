/**
 * Whether Listening hears, as her island says it: the switch alone says what the person asked for,
 * not that it works. Off; hearing, while the desk itself has a microphone open for her; or deaf,
 * with the switch on and no microphone open: it was refused or unplugged, or the desk's mode keeps
 * it closed. Her ear changes hands as a turn starts and ends, so a gap counts after `STEADY_MS`.
 * A desk that cannot tell which microphones are open is taken at its switch's word.
 */
import type { CaptureInForce } from "../bridge/types";
import type { ShellCtx } from "../shell/context";

export type EarState = "off" | "hearing" | "deaf";

/** How long no microphone may be open before she counts as deaf. */
export const STEADY_MS = 2000;

/** The runtime's own captures are her ears; one app's sound for subtitles is no microphone. */
const hers = (captures: readonly CaptureInForce[]) =>
  captures.some((c) => c.caller === "desk" && c.source !== "app");

export interface EarWatch {
  now(): EarState;
  dispose(): void;
}

/** Follow Listening and the microphones open; `changed` runs after each later change. */
export function watchEar(
  ctx: Pick<ShellCtx, "store" | "ticker"> & {
    bridge: { audio?: Pick<ShellCtx["bridge"]["audio"], "captures" | "capture" | "wake"> };
  },
  changed: () => void,
): EarWatch {
  const { store, ticker, bridge } = ctx;
  const audio = bridge.audio;
  // Without a wake engine Listening opens her ear line by line: an ear closed means nothing.
  const tells = Boolean(audio?.captures && audio.capture && audio.wake);
  let open = false;
  let state: EarState = "off";
  let waiting: (() => void) | undefined;
  let watching = false;
  const become = (next: EarState) => {
    if (next === state) return;
    state = next;
    if (watching) changed();
  };
  const look = () => {
    const on = store.get().listening;
    if (!on || open || !tells) {
      waiting?.();
      waiting = undefined;
      become(on ? "hearing" : "off");
      return;
    }
    if (state === "deaf") return;
    become("hearing");
    waiting ??= ticker.after(STEADY_MS, () => {
      waiting = undefined;
      become("deaf");
    });
  };
  const offStore = store.watch((s) => s.listening, look);
  const offCaptures = audio?.captures?.((captures) => {
    open = hers(captures);
    look();
  });
  look();
  watching = true;
  return {
    now: () => state,
    dispose: () => {
      waiting?.();
      offStore();
      offCaptures?.();
    },
  };
}
