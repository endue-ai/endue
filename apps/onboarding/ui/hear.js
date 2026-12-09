// Hearing the person in the first run: the Mac's own on-device recogniser (ADR 0406) through the
// app's microphone, `audio.capture.start` with `transcribe` in the language she hears. The words so far
// come as `audio.heard`; once the person has spoken and then stayed quiet, the capture stops and its
// final words answer the question. Where nothing recognises speech, or the OS refuses it, she simply
// does not listen: the field is always there to type in. No DOM, so vitest can run it.

/** Above this level (dBFS) a frame is speech. */
export const SPEECH_DB = -42;
/** Quiet this long after speech ends the line. */
export const END_SILENCE_MS = 1100;
/** A line is cut after this long, however it goes on. */
export const MAX_LINE_MS = 15000;

const MIC = { permission: "audio:capture" };

/** A frame's level from 0 (silence) to 1 (a near voice), for the ring around her. */
export function levelOf(rmsDb) {
  if (!Number.isFinite(rmsDb)) return 0;
  return Math.min(1, Math.max(0, (rmsDb + 60) / 40));
}

const LEAD = {
  en: [
    /^(hi|hello|hey)[,!.]?\s+/i,
    /^(my name is|my name's|i am|i'm|im|call me|it's|it is|this is)\s+/i,
  ],
  ko: [/^(안녕하세요|안녕)[,!.]?\s*/, /^(제 이름은|내 이름은|이름은|저는|전|나는|난)\s*/],
};
const TAIL = {
  en: [/\s+(here|please)$/i],
  ko: [/\s*(라고 불러 ?주세요|라고 불러 ?줘|라고 해요|라고 합니다)$/, /(입니다|이에요|예요|이야)$/],
};

/**
 * The name in what was said: "My name is Ada." is Ada, "제 이름은 김동수입니다" is 김동수. What is
 * left is trimmed of punctuation; the caller keeps at most 24 characters.
 * @param {string} said
 * @param {string} lang
 */
export function nameFrom(said, lang) {
  let text = said
    .trim()
    .replace(/[.!?。！？,，]+$/u, "")
    .trim();
  for (const pattern of LEAD[lang] ?? LEAD.en) text = text.replace(pattern, "").trim();
  for (const pattern of TAIL[lang] ?? TAIL.en) text = text.replace(pattern, "").trim();
  return text.replace(/^["“'‘]+|["”'’]+$/gu, "").trim();
}

/**
 * Listen once for a line in `lang`. `heard(text)` gets the words so far, `level(0..1)` each frame's
 * loudness and `done(text)` the final words, once. Resolves with `stop()`, or null when nothing here
 * turns speech into words (or the OS or the person refused): then the person types.
 * @param {{ call(method: string, params: unknown): Promise<any>, onEvent(listener: (event: any) => void): () => void }} bridge
 * @param {string} lang
 * @param {{ heard?(text: string): void, level?(level: number): void, done(text: string): void }} hands
 * @param {() => number} [now]
 */
export async function listen(bridge, lang, hands, now = () => Date.now()) {
  let captureId = null;
  let words = "";
  let finished = false;
  /** When speech began, null before it did. */
  let spokeAt = null;
  let loudAt = 0;
  let stopping = false;
  const early = [];
  const finish = (text) => {
    if (finished) return;
    finished = true;
    off();
    hands.done(text.trim());
  };
  const stopCapture = () => {
    if (stopping || !captureId) return;
    stopping = true;
    void bridge.call("audio.capture.stop", { captureId, scope: MIC }).catch(() => finish(words));
  };
  const hear = (event) => {
    if (finished) return;
    if (!captureId) {
      // Frames can come before the start answers: keep them for this capture.
      early.push(event);
      return;
    }
    if (event.data?.captureId !== captureId) return;
    if (event.event === "audio.frame") {
      const at = now();
      hands.level?.(levelOf(event.data.rmsDb));
      if (event.data.rmsDb > SPEECH_DB) {
        spokeAt ??= at;
        loudAt = at;
      }
      const spoke = spokeAt !== null;
      const quiet = spoke && words !== "" && at - loudAt > END_SILENCE_MS;
      if (quiet || (spoke && at - spokeAt > MAX_LINE_MS)) stopCapture();
    } else if (event.event === "audio.heard") {
      words = event.data.text ?? "";
      if (event.data.final) finish(words);
      else hands.heard?.(words);
    } else if (event.event === "audio.ended") {
      hands.level?.(0);
      finish(words);
    }
  };
  const off = bridge.onEvent(hear);
  try {
    const started = await bridge.call("audio.capture.start", { scope: MIC, transcribe: { lang } });
    captureId = started.captureId;
  } catch {
    off();
    return null;
  }
  for (const event of early.splice(0)) hear(event);
  return {
    stop() {
      if (finished) return;
      finished = true;
      off();
      hands.level?.(0);
      void bridge.call("audio.capture.stop", { captureId, scope: MIC }).catch(() => {});
    },
  };
}
