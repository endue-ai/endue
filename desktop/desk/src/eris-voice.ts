import {
  type CloudHeard,
  type CloudSpoken,
  type CloudVoiceHost,
  type ErisVoiceHost,
  type mountDesk,
  type Piece,
  pipedLine,
  type VoiceOutHost,
  type VoiceStatus,
} from "@endue-ai/runtime";
import { invoke, listen } from "./host";
import { type Lang, words } from "./words";

/** What the shell says when endue AI answered a call of `eris_cloud_voice`, or did not (ADR 0515). */
const CLOUD_EVENT = "eris://cloud-voice";
/** A call the shell never answers is let go after this; the runtime has long moved on by then. */
const CLOUD_FORGET_MS = 15_000;
type CloudAnswer = { id: string } & (CloudHeard | CloudSpoken);

/** endue AI's ear and voice through the shell, which holds the token: each call by its id. */
export function cloudVoice(): CloudVoiceHost {
  const waiting = new Map<string, (answer: CloudAnswer) => void>();
  let heard: Promise<unknown> | undefined;
  const hear = () =>
    (heard ??= listen<CloudAnswer>(CLOUD_EVENT, ({ payload }) => {
      waiting.get(payload.id)?.(payload);
    }));
  const ask = async <T extends CloudHeard | CloudSpoken>(args: Record<string, unknown>) => {
    const id = crypto.randomUUID();
    try {
      await hear();
      const answer = new Promise<CloudAnswer>((resolve) => {
        waiting.set(id, resolve);
        setTimeout(() => resolve({ id, ok: false, reason: "timeout" }), CLOUD_FORGET_MS);
      }).finally(() => waiting.delete(id));
      await invoke("eris_cloud_voice", { id, ...args });
      const { id: _, ...rest } = await answer;
      if (!rest.ok) return { ok: false, reason: rest.reason } as T;
      return (
        "text" in rest
          ? { ok: true, text: rest.text }
          : {
              ok: true,
              format: rest.format,
              data: rest.data,
              ...(rest.voice ? { voice: rest.voice } : {}),
            }
      ) as T;
    } catch {
      waiting.delete(id);
      return { ok: false, reason: "failed" } as T;
    }
  };
  return {
    ready: () =>
      invoke<{ ready: boolean }>("eris_cloud_voice", { action: "status" }).then(
        (s) => s.ready,
        () => false,
      ),
    dictate: (wav, durationMs, lang) =>
      ask<CloudHeard>({ action: "dictate", wav, durationMs, lang }),
    speech: (text, lang, seq) => ask<CloudSpoken>({ action: "speech", text, lang, seq }),
    warm: () => void invoke("eris_cloud_voice", { action: "warm" }).catch(() => {}),
  };
}

const call = (action: string, args: Record<string, unknown> = {}) =>
  invoke<VoiceStatus>("eris_voice", { action, ...args });

/**
 * Subscribe before starting audio, including when interrupted while setting up the listener. With
 * `piece`, the shell sends the line's samples here instead of playing them (ADR 0759).
 */
function playback(
  action: "speak" | "recording",
  id: string,
  args: Record<string, unknown>,
  piece?: Piece,
) {
  let stopped = false;
  let sent = false;
  let off: (() => void) | undefined;
  let finish: (() => void) | undefined;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    void (async () => {
      const ended = await listen<{ id: string; ok: boolean }>(
        "eris://voice-ended",
        ({ payload }) => {
          if (payload.id !== id) return;
          if (payload.ok) resolve();
          else reject(Error("Voice playback unavailable"));
        },
      );
      const pieces = piece
        ? await listen<{ id: string; pcm: string; rate: number }>(
            "eris://voice-pcm",
            ({ payload }) => {
              if (payload.id === id) piece(payload.pcm, payload.rate);
            },
          )
        : undefined;
      off = () => {
        ended();
        pieces?.();
      };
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

/**
 * The shell's local and system voices. Given the desk's own output (`out`), her lines play there
 * (ADR 0759): the shell sends their samples, and the person can cut in over her.
 */
export function nativeVoice(out?: VoiceOutHost): ErisVoiceHost {
  const speak = (args: Record<string, unknown>, text: string) => {
    const plain = () => playback("speak", crypto.randomUUID(), args);
    if (!out) return plain();
    const id = crypto.randomUUID();
    const piped = (piece: Piece) => playback("speak", id, { ...args, pipe: true }, piece);
    return pipedLine(out, text, piped, plain);
  };
  return {
    status: () => call("status"),
    choose: (version, change) => call("choose", { version, ...change }),
    later: () => call("later"),
    retry: () => call("retry"),
    warm: () => void call("warm", out ? { pipe: true } : {}).catch(() => {}),
    cuts: out !== undefined,
    pick: (voice) => call("pick", { voice }),
    speak: (text, lang, voice) => speak(voice ? { text, lang, voice } : { text, lang }, text),
    cloud: cloudVoice(),
  };
}

/** A fresh profile may refuse HTML audio until a gesture. The first-run app can still narrate. */
export function firstRunVoice(
  commands: ReturnType<typeof mountDesk>["runtime"]["commands"],
  lang: () => Lang,
) {
  let active: { id: string; stop(): void } | undefined;
  const remove = commands.define("desk.eris.play-recording", {
    owner: "desk",
    title: () => words(lang(), "desk.eris.playRecording"),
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
