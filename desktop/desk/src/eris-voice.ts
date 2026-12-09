import type { ErisVoiceHost, mountDesk, VoiceStatus } from "@endue-ai/runtime";
import { invoke, listen } from "./host";
import en from "./messages/en.json";
import ko from "./messages/ko.json";

const call = (action: string, args: Record<string, unknown> = {}) =>
  invoke<VoiceStatus>("eris_voice", { action, ...args });

/** Subscribe before starting audio, including when interrupted while setting up the listener. */
function playback(action: "speak" | "recording", id: string, args: Record<string, unknown>) {
  let stopped = false;
  let sent = false;
  let off: (() => void) | undefined;
  let finish: (() => void) | undefined;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    void (async () => {
      off = await listen<{ id: string; ok: boolean }>("eris://voice-ended", ({ payload }) => {
        if (payload.id !== id) return;
        if (payload.ok) resolve();
        else reject(Error("Voice playback unavailable"));
      });
      if (stopped) {
        off();
        return;
      }
      sent = true;
      await call(action, { id, ...args });
    })().catch(reject);
  }).finally(() => off?.());
  return {
    done,
    stop() {
      stopped = true;
      if (sent) void call("stop", { id }).catch(() => {});
      finish?.();
    },
  };
}

export function nativeVoice(): ErisVoiceHost {
  return {
    status: () => call("status"),
    choose: (version, change) => call("choose", { version, ...change }),
    later: () => call("later"),
    retry: () => call("retry"),
    warm: () => void call("warm").catch(() => {}),
    speak: (text, lang) => playback("speak", crypto.randomUUID(), { text, lang }),
  };
}

/** A fresh profile may refuse HTML audio until a gesture. The first-run app can still narrate. */
export function firstRunVoice(
  commands: ReturnType<typeof mountDesk>["runtime"]["commands"],
  lang: "ko" | "en",
) {
  let active: { id: string; stop(): void } | undefined;
  const remove = commands.define("desk.eris.play-recording", {
    owner: "desk",
    title: { en, ko }[lang]["desk.eris.playRecording"],
    async run(args, from) {
      if (
        from.caller !== "endue.onboarding" ||
        !args ||
        typeof args !== "object" ||
        !("id" in args) ||
        typeof args.id !== "string" ||
        args.id.length > 64
      ) {
        throw Error("Only the first-run app can play its recordings");
      }
      const id = "recording-" + args.id;
      if (!("key" in args)) {
        if (active?.id === id) active.stop();
        return;
      }
      active?.stop();
      const clip = playback("recording", id, { key: args.key });
      active = { id, stop: clip.stop };
      try {
        await clip.done;
      } finally {
        if (active?.id === id) active = undefined;
      }
    },
  });
  return () => {
    active?.stop();
    remove();
  };
}
