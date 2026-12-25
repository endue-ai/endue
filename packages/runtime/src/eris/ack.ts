/**
 * Her short ack while the brain thinks (ADR 0611): "네, 볼게요", said when nothing of the answer can
 * be spoken yet, from her catalogs, never the same twice in a row. It never waits on the network:
 * each ack is synthesized by endue AI in the background and kept in the desk's store, one key each
 * (the store keeps 64 KiB a key), with the voice it was read in. An ack is said only in the voice
 * her answers come in (ADR 0883): once a run one ack is asked again to hear that voice, and acks
 * kept in another, or kept before voices were named, are made again. An ack not kept yet is not
 * said, and while endue AI does not speak for her there is none: endue AI is her only voice
 * (ADR 0827).
 */
import type { Language } from "@endue-ai/bridge";
import { type CloudLangs, cloudLangs } from "./cloud-langs";
import type { CloudVoiceHost } from "./cloud-voice";
import { erisText } from "./copy";
import type { Speech } from "./talk-types";
import { type SpokenVoice, spokenVoice } from "./voice-id";

/** After the line ended (the pause that ends it included), she waits this long before her ack. */
export const ACK_AFTER_MS = 150;
/** How many acks each language has in her catalogs (`eris.ack.line1` and on). */
export const ACK_COUNT = 5;

/** A kept ack; `voice` is the voice endue AI read it in (`""`: it named none; absent: kept before). */
type Kept = { text: string; format: string; data: string; voice?: string };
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
  /** A kept clip played as her voice plays (the desk's output, or the page). */
  play(format: string, data: string, text: string): Speech | null;
  storage?: Store;
  /** The languages endue AI is asked for, shared with her voice: its own unless given. */
  langs?: CloudLangs;
  /** The voice endue AI reads her in, shared with her answers: its own unless given. */
  voice?: SpokenVoice;
  random?: () => number;
}

/** Her acks: `say` one now, or null; `warm` keeps endue AI's acks in `lang` on this computer. */
export function ackVoice(deps: AckVoiceDeps) {
  const pick = ackPicker(deps.random);
  const langs = deps.langs ?? cloudLangs();
  const voice = deps.voice ?? spokenVoice();
  const kept = new Map<string, Kept>();
  const warming = new Set<Language>();
  /** The languages whose acks are kept this run: made again when her voice changes. */
  const warmed = new Set<Language>();
  const key = (lang: Language, index: number) => `eris.ack.${lang}.${index + 1}`;
  const cloud = (lang: Language) =>
    deps.host && deps.on() && langs.open(lang) ? deps.host : undefined;
  /** Whether `clip` is `text` in the voice endue AI reads her in now. */
  const fits = (clip: Kept | undefined, text: string): clip is Kept =>
    clip?.text === text && clip.voice !== undefined && clip.voice === voice.now();
  /** Keep ack `index` of `lang`: from the store when it is in her voice now, else from endue AI. */
  const keep = async (
    host: CloudVoiceHost,
    lang: Language,
    text: string,
    index: number,
    fresh = false,
  ) => {
    const at = key(lang, index);
    if (!fresh) {
      if (fits(kept.get(at), text)) return;
      const stored = await deps.storage?.get<Kept>(at).catch(() => undefined);
      if (fits(stored, text)) {
        kept.set(at, stored);
        return;
      }
    }
    const spoken = await host.speech(text, lang, 0).catch(() => undefined);
    if (!spoken) return;
    if (!spoken.ok) return langs.missed(lang, spoken.reason);
    langs.spoke(lang);
    voice.heard(spoken.voice);
    const clip = { text, format: spoken.format, data: spoken.data, voice: spoken.voice ?? "" };
    kept.set(at, clip);
    await deps.storage?.set(at, clip).catch(() => {});
  };
  const warm = async (lang: Language) => {
    const host = cloud(lang);
    if (!host || warming.has(lang)) return;
    warming.add(lang);
    try {
      if (!(await host.ready().catch(() => false))) return;
      const all = acks(lang);
      let index = 0;
      // Her voice is heard first: before endue AI has read anything this run, an ack is asked
      // again rather than read back. A language endue AI has not spoken yet is asked one ack at a
      // time, until it speaks it or answers that it does not have it.
      for (; index < all.length && (voice.now() === undefined || !langs.has(lang)); index++) {
        if (!langs.open(lang)) return;
        await keep(host, lang, all[index] ?? "", index, voice.now() === undefined);
      }
      await Promise.all(all.slice(index).map((text, i) => keep(host, lang, text, index + i)));
      warmed.add(lang);
    } finally {
      warming.delete(lang);
    }
  };
  // Her answers came in another voice: her acks are made again in it.
  voice.onChange(() => {
    for (const lang of warmed) void warm(lang);
  });
  return {
    warm,
    say(lang: Language): Speech | null {
      const { index, text } = pick(lang);
      if (!cloud(lang)) return null;
      const clip = kept.get(key(lang, index));
      if (fits(clip, text)) return deps.play(clip.format, clip.data, text);
      void warm(lang);
      return null;
    },
  };
}
