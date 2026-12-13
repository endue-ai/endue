/**
 * Her ear while the person is away (ADR 0631). The Hey Eris controller (`eris/wake.ts`) closes its
 * wake capture while the screen is locked, as the shell tells it; this lock is the shell's or the
 * attention state's `listen` false, which the core reads from the lock and sleeping displays on
 * every OS it can. Away by no input alone keeps her ear open: someone reading or across the room
 * may call her, and her name heard brings them back.
 */
import type { ShellBridge } from "../bridge/types";
import type { Attention } from "./state";

type Screen = NonNullable<ShellBridge["screen"]>;

export function earLock(
  screen: ShellBridge["screen"],
  attention: Attention | undefined,
): Screen | undefined {
  if (!screen && !attention) return undefined;
  return {
    locked(listener) {
      let shell = false;
      let told: boolean | undefined;
      const tell = () => {
        const locked = shell || attention?.now().listen === false;
        if (locked === told) return;
        told = locked;
        listener(locked);
      };
      const offShell = screen?.locked((locked) => {
        shell = locked;
        tell();
      });
      const offCore = attention?.watch(() => tell());
      tell();
      return () => {
        offShell?.();
        offCore?.();
      };
    },
  };
}
