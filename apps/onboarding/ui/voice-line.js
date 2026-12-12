// How a line of Eris's lasts and how her body says it: a recorded line takes the time its recording
// takes (recordings/clips.js), its words spread over her voice, and it stays until she has said it,
// so the next line waits for her breath and not for a guess from the letters. Her body moves with the
// recording as it is heard, a pulse a syllable and her rings with its loudness, as the shell's moves
// with her voice.

import { wordsFromText } from "eris/soul-text.js";
import { CLIPS, FRAME_MS } from "./recordings/clips.js";
import { recordedVoice, recordingOf } from "./recordings.js";

/** Without a recording a line's words spread at about speaking speed. */
export const MS_PER_CHAR = 55;

/** The voice of the first run, moving `orb()` with each recording it plays. */
export function herVoice(commands, orb) {
  return recordedVoice(commands, undefined, undefined, {
    started: (key) => {
      const clip = CLIPS[key];
      if (clip) orb()?.say(clip, FRAME_MS);
    },
    stopped: () => orb()?.hush(),
  });
}

/**
 * When a line's words show and when it leaves (`out`, null when it stays), and whether a recording
 * says it. `recording` is the words the recording says (a name or a time left out).
 * @param {string} text
 * @param {number} at
 * @param {{ words?: { t: string, at: number }[], out?: number, stay?: boolean, recording?: string, speak?: boolean }} options
 */
export function lineTimes(text, at, { words, out, stay = false, recording = text, speak = true }) {
  const key = speak ? recordingOf(recording) : undefined;
  const clip = key ? CLIPS[key] : undefined;
  const span = clip ? clip.end - clip.start : Math.max(400, text.length * MS_PER_CHAR);
  const spoken = words ?? wordsFromText(text, at + (clip?.start ?? 0), span);
  const last = Math.max(spoken[spoken.length - 1]?.at ?? at, clip ? at + clip.end : at);
  const hold = 1000 + Math.min(400, text.length * 10);
  const until = out === undefined ? last + hold : clip ? Math.max(out, at + clip.end + 300) : out;
  return { spoken, out: stay ? null : until, recorded: clip !== undefined };
}
