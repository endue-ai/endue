/**
 * A model the desk takes on its own (ADR 0882): once the desk has a use for it, the shell downloads
 * it (desk-voice, pinned to its commit and SHA-256, which the crate that reads the file checks again)
 * unless the person turned it off or removed it. What the line-end model (`line-end-model.ts`) and
 * memory's (`meaning-model.ts`) share: its download, its status with the licences it comes under in
 * full, and the command Settings drives it through, run by the desk only: Stop, Retry, Turn off (the
 * no; the file stays), Turn on, and Remove (a no too).
 */
import type { ShellCtx } from "../shell/context";
import type { SpeakerModelStatus } from "./voice-print";

export interface KeptModelStatus extends SpeakerModelStatus {
  /** The licences the model comes under, in full (the NOTICE of the crate that reads it). */
  notice?: string;
  /** Neither taken nor refused: the desk had no use for it so far (ADR 0994). */
  undecided?: boolean;
}

/** The model's download, on the shell's private command. */
export interface KeptModelHost {
  status(): Promise<KeptModelStatus>;
  /** `true` is the yes, which downloads it; `false` turns it off and stops a download. */
  choose(version: string, local: boolean): Promise<KeptModelStatus>;
  retry(): Promise<KeptModelStatus>;
  remove(): Promise<KeptModelStatus>;
  /** Take it on its own unless the person said no, and download it when its wait allows. */
  keep(): Promise<KeptModelStatus>;
}

/** `download` is `on`, kept for a step that names it. */
export type KeptModelAction = "status" | "download" | "stop" | "retry" | "on" | "off" | "remove";

/** Whether the desk uses the model: it is taken or turned on, and the file came whole. */
export const inUse = (status: KeptModelStatus | null | undefined): boolean =>
  status?.local === true && status.phase === "ready";

export interface KeptModelOptions {
  model: KeptModelHost;
  /** The command Settings runs with `{ action }`, answered with the model's status after it. */
  command: string;
  title(): string;
  keywords: string[];
  /** Told each status the desk learns of; null for one that could not be read. */
  seen(status: KeptModelStatus | null): void;
}

/** Define the model's command; `keep` has the shell take it, one ask at a time. */
export function mountKeptModel(
  ctx: Pick<ShellCtx, "runtime">,
  { model, command, title, keywords, seen }: KeptModelOptions,
): { keep(): void; stop(): void } {
  const told = (status: KeptModelStatus | null) => {
    seen(status);
    return status;
  };
  let asking = false;
  const act = async (action: KeptModelAction): Promise<KeptModelStatus | null> => {
    const status = await model.status().catch(() => null);
    if (!status) return told(null);
    switch (action) {
      case "download":
      case "on":
        return told(await model.choose(status.version, true));
      case "stop":
      case "off":
        return told(await model.choose(status.version, false));
      case "retry":
        return told(await model.retry());
      case "remove":
        return told(await model.remove());
      default:
        return told(status);
    }
  };
  return {
    keep() {
      if (asking) return;
      asking = true;
      void model
        .keep()
        .then(told, () => null)
        .finally(() => {
          asking = false;
        });
    },
    stop:
      ctx.runtime.commands?.define(command, {
        title,
        owner: "desk",
        keywords,
        run: (args, from) => {
          // Only the person's own desk: an app that may run commands never downloads a model.
          if (from.caller && from.caller !== "desk") throw new Error("the desk alone runs this");
          return act((args as { action?: KeptModelAction } | undefined)?.action ?? "status");
        },
      }) ?? (() => {}),
  };
}
