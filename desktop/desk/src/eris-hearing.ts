import type { ShellBridge } from "@endue-ai/runtime";
import { invoke as shell } from "./host";

type HearingHost = NonNullable<ShellBridge["hearing"]>;
type HearingStatus = Awaited<ReturnType<HearingHost["status"]>>;
type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * Eris's hearing model off macOS (ADR 0546), through the shell's private `eris_voice` command
 * with `model: "hearing"`: the main page alone may download or remove it.
 */
export function nativeHearing(invoke: Invoke = shell): HearingHost {
  const call = (action: string, args: Record<string, unknown> = {}) =>
    invoke<HearingStatus>("eris_voice", { model: "hearing", action, ...args });
  return {
    status: () => call("status"),
    choose: (version, local) => call("choose", { version, local }),
    later: () => call("later"),
    retry: () => call("retry"),
    remove: () => call("remove"),
  };
}
