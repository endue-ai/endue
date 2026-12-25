/**
 * One telephone call over the bridge (ADR 0966): placed with `call.start`, told by `call.changed`,
 * her voice into it with `call.say` and the other side out of it as words, by the computer's own
 * recogniser (`audio.capture.start` of the call's process, not played aloud). An event may come
 * before the call that started it returned its number; it is kept until then.
 */
import type { BridgeClient, BridgeEvent, CallEnd, Language } from "@endue-ai/bridge";
import type { VoiceOutHost, VoicePlayed } from "../eris/voice-out";

export type Core = Pick<BridgeClient, "call" | "onEvent">;

/** What a call tells while it goes on; `ended` comes once and last. */
export interface Ring {
  /** It rings there, or the Mac waits for the person's press on Call. */
  waits(state: "calling" | "press"): void;
  /** Somebody or something answered. */
  answered(): void;
  /** What they say: line `n` of the recogniser's, as it stands. */
  heard(n: number, text: string, final: boolean): void;
  ended(reason: CallEnd): void;
}

export interface Placed {
  /** Her voice into the call. */
  out: VoiceOutHost;
  /** Hang up. */
  end(): void;
}

const SCOPE = { permission: "audio:capture" } as const;
/** Events kept until the call has its number. */
const EARLY_MOST = 64;

const base64 = (samples: Int16Array): string => {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  for (const [i, sample] of samples.entries()) view.setInt16(i * 2, sample, true);
  let bytes = "";
  for (let i = 0; i < view.byteLength; i++) bytes += String.fromCharCode(view.getUint8(i));
  return btoa(bytes);
};

const REGIONS: Record<Language, string> = {
  ko: "KR",
  en: "US",
  ja: "JP",
  zh: "CN",
  fr: "FR",
  de: "DE",
};

/** The country whose numbers the person writes without a +: their computer's, else their language's. */
export function regionOf(
  lang: Language,
  locales: readonly string[] = globalThis.navigator?.languages ?? [],
): string {
  for (const locale of locales) {
    const region = /[-_]([A-Z]{2})(?:[-_.]|$)/u.exec(locale)?.[1];
    if (region) return region;
  }
  return REGIONS[lang];
}

/** Call `number`; they speak `lang` there. Rejects when the call could not be placed. */
export async function place(
  core: Core,
  { number, region, lang }: { number: string; region: string; lang: Language },
  ring: Ring,
): Promise<Placed> {
  let call: string | undefined;
  let capture: string | undefined;
  let over = false;
  const early: BridgeEvent[] = [];
  const played = new Set<(played: VoicePlayed) => void>();

  const deafen = () => {
    if (capture === undefined) return;
    void core.call("audio.capture.stop", { captureId: capture, scope: SCOPE }).catch(() => {});
  };
  const close = (reason: CallEnd) => {
    if (over) return;
    over = true;
    off();
    deafen();
    ring.ended(reason);
  };
  const hangUp = (reason: CallEnd) => {
    if (over || call === undefined) return;
    void core.call("call.end", { call }).catch(() => {});
    close(reason);
  };
  /** Hear the process their voice comes out of; a call she cannot hear is over. */
  const listen = async (pid: number | undefined) => {
    const app = { ...(pid === undefined ? {} : { pid }), quiet: true };
    const started = await core
      .call("audio.capture.start", { scope: SCOPE, app, transcribe: { lang, lines: true } })
      .catch(() => undefined);
    capture = started?.captureId;
    if (over) deafen();
    else if (!started) hangUp("failed");
  };
  const on = (event: BridgeEvent): void => {
    if (over) return;
    if (event.event === "call.changed" && event.data.call === call) {
      const { state, pid, reason } = event.data;
      if (state === "ended") close(reason ?? "failed");
      else if (state === "talking") {
        void listen(pid);
        ring.answered();
      } else ring.waits(state);
    } else if (event.event === "call.said" && event.data.call === call) {
      const { line, hushed } = event.data;
      for (const tell of [...played]) tell({ line, reason: hushed ? "hushed" : "done" });
    } else if (event.event === "audio.heard" && event.data.captureId === capture) {
      ring.heard(event.data.line ?? 0, event.data.text, event.data.final);
    } else if (event.event === "audio.ended" && event.data.captureId === capture) {
      // The person ended it where the desk shows what listens, or the sound went away.
      capture = undefined;
      hangUp(event.data.reason === "stopped_by_person" ? "stopped" : "failed");
    }
  };
  const off = core.onEvent((event) => {
    if (call !== undefined) on(event);
    else if (event.event.startsWith("call.") && early.length < EARLY_MOST) early.push(event);
  });
  try {
    call = (await core.call("call.start", { number, region })).call;
  } catch (error) {
    over = true;
    off();
    throw error;
  }
  const id = call;
  for (const event of early.splice(0)) on(event);
  return {
    end: () => hangUp("stopped"),
    out: {
      play: async (line, samples, sampleRate, last) => {
        await core.call("call.say", { call: id, line, pcm: base64(samples), sampleRate, last });
      },
      hush: async () => {
        await core.call("call.hush", { call: id });
      },
      onPlayed: (listener) => {
        played.add(listener);
        return () => played.delete(listener);
      },
    },
  };
}
