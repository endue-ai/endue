/**
 * Her short ack while the brain thinks (ADR 0611): "네, 볼게요", said when nothing of the answer can
 * be spoken yet, from her catalogs, never the same twice in a row. It never waits on the network:
 * the desk's own voices say it as it is, and with endue AI's voice each ack is synthesized once,
 * in the background, and kept in the desk's store, one key each (the store keeps 64 KiB a key).
 * An ack not kept yet is not said: her voice never changes in the middle of a turn.
 */
import type { Language } from "@endue-ai/bridge";
import { CLOUD_LANGS, type CloudVoiceHost } from "./cloud-voice";
import { erisText } from "./copy";
import type { Speech } from "./talk-types";

/** After the line ended (the pause that ends it included), she waits this long before her ack. */
export const ACK_AFTER_MS = 150;
/** How many acks each language has in her catalogs (`eris.ack.line1` and on). */
export const ACK_COUNT = 5;

type Kept = { text: string; format: string; data: string };
type Store = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
};

/** Her acks in `lang`. */
export function acks(lang: Language): string[] {
  return Array.from({ length: ACK_COUNT }, (_, i) =>
    erisText(lang, `ack.line${i + 1}` as Parameters<typeof erisText>[1]),
  );
}

/** Picks an ack, never the one picked last. */
export function ackPicker(random: () => number = Math.random) {
  let last = -1;
  return (lang: Language): { index: number; text: string } => {
    const all = acks(lang);
    let index = Math.floor(random() * (last < 0 ? all.length : all.length - 1));
    if (last >= 0 && index >= last) index += 1;
    index = Math.min(index, all.length - 1);
    last = index;
    return { index, text: all[index] ?? "" };
  };
}

export interface AckVoiceDeps {
  /** endue AI's voice, where the shell reaches it. */
  host?: CloudVoiceHost;
  /** Whether her replies go through endue AI now. */
  on(): boolean;
  /** The desk's own voice. */
  local(text: string, lang: Language): Speech | null;
  /** A kept clip played as her voice plays (the desk's output, or the page). */
  play(format: string, data: string, text: string): Speech | null;
  storage?: Store;
  random?: () => number;
}

/** Her acks: `say` one now, or null; `warm` keeps endue AI's acks in `lang` on this computer. */
export function ackVoice(deps: AckVoiceDeps) {
  const pick = ackPicker(deps.random);
  const kept = new Map<string, Kept>();
  const warming = new Set<Language>();
  const key = (lang: Language, index: number) => `eris.ack.${lang}.${index + 1}`;
  const cloud = (lang: Language) =>
    deps.host && deps.on() && CLOUD_LANGS.includes(lang) ? deps.host : undefined;
  const warm = async (lang: Language) => {
    const host = cloud(lang);
    if (!host || warming.has(lang)) return;
    warming.add(lang);
    try {
      if (!(await host.ready().catch(() => false))) return;
      await Promise.all(
        acks(lang).map(async (text, index) => {
          const at = key(lang, index);
          if (kept.get(at)?.text === text) return;
          const stored = await deps.storage?.get<Kept>(at).catch(() => undefined);
          if (stored?.text === text) {
            kept.set(at, stored);
            return;
          }
          const spoken = await host.speech(text, lang, 0).catch(() => undefined);
          if (!spoken?.ok) return;
          const clip = { text, format: spoken.format, data: spoken.data };
          kept.set(at, clip);
          await deps.storage?.set(at, clip).catch(() => {});
        }),
      );
    } finally {
      warming.delete(lang);
    }
  };
  return {
    warm,
    say(lang: Language): Speech | null {
      const { index, text } = pick(lang);
      if (!cloud(lang)) return deps.local(text, lang);
      const clip = kept.get(key(lang, index));
      if (clip?.text === text) return deps.play(clip.format, clip.data, text);
      void warm(lang);
      return null;
    },
  };
}
