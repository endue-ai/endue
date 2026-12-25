/**
 * Her voice on the phone (ADR 0966): the one she has on the desk, endue AI's (ADR 0827), each line
 * asked for sentence by sentence and played into the call. What she always says (who she is, that
 * they please wait) is fetched while it rings, so it is said at once. There is nothing to read
 * instead on a phone: a line endue AI does not say, asked twice, was not said.
 */
import type { Language } from "@endue-ai/bridge";
import {
  type CloudMissReason,
  type CloudVoiceHost,
  inTime,
  miss,
  SPEECH_DEADLINE_MS,
  sentences,
} from "../eris/cloud-voice";
import { readAloud } from "../eris/speech-text";
import { VOLUME_DB } from "../eris/voice-level";
import { type Decode, deskVoice, type VoiceOutHost } from "../eris/voice-out";

type Clip = { ok: true; data: string; text: string } | { ok: false; reason: CloudMissReason };

/** The lines kept for the next call. */
const KEPT_MOST = 30;

export class CallVoice {
  readonly #cloud: CloudVoiceHost;
  readonly #decode: Decode | undefined;
  /** The clips of each line, by language and words. */
  readonly #clips = new Map<string, Promise<Clip>[]>();

  constructor(cloud: CloudVoiceHost, decode?: Decode) {
    this.#cloud = cloud;
    this.#decode = decode;
  }

  /** Fetch `text` ahead; why her voice does not say it, if it does not. */
  async ready(text: string, lang: Language): Promise<CloudMissReason | undefined> {
    const clips = await Promise.all(this.#clipsOf(text, lang));
    return clips.find((clip) => !clip.ok)?.reason;
  }

  /** Say `text` through `out`; false when it was not all said. */
  async say(text: string, lang: Language, out: VoiceOutHost): Promise<boolean> {
    const play = deskVoice(out, this.#decode, () => VOLUME_DB.normal);
    for (const clip of this.#clipsOf(text, lang)) {
      const got = await clip;
      if (!got.ok) return false;
      const said = await play(got.data, got.text).done.then(
        () => true,
        () => false,
      );
      if (!said) return false;
    }
    return true;
  }

  #clipsOf(text: string, lang: Language): Promise<Clip>[] {
    const key = `${lang}\n${text}`;
    const kept = this.#clips.get(key);
    if (kept) return kept;
    const clips = sentences(text, lang)
      .map((sentence) => readAloud(sentence, lang).text)
      .filter(Boolean)
      .map((said, i) => this.#clip(said, lang, i));
    this.#clips.set(key, clips);
    for (const old of [...this.#clips.keys()].slice(0, -KEPT_MOST)) this.#clips.delete(old);
    // A line that failed is asked for anew the next time.
    void Promise.all(clips).then((got) => {
      if (got.some((clip) => !clip.ok) && this.#clips.get(key) === clips) this.#clips.delete(key);
    });
    return clips;
  }

  async #clip(text: string, lang: Language, seq: number): Promise<Clip> {
    for (let again = 0; ; again++) {
      const asked = this.#cloud.speech(text, lang, seq).catch(() => miss("failed"));
      const got = await inTime(asked, SPEECH_DEADLINE_MS, miss("timeout"));
      if (got.ok) return { ok: true, data: got.data, text };
      if (again > 0 || got.reason === "signed_out" || got.reason === "unsupported") return got;
    }
  }
}
