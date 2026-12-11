// Fleet's three tones (ADR 0543), made here from sine notes and nothing recorded: each is a few
// short notes with a soft overtone, a quick attack and a falling tail, written as 16-bit mono WAV
// at 22 050 Hz. They are licensed with the repository. `node apps/fleet/tones.mjs` writes them
// to ui/tones/; the tests check that the files committed are exactly what this writes.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 22_050;
/** Each tone's notes: a pitch in hertz, and when it starts and how long it lasts in seconds. */
const NOTES = {
  // Two notes going up: something waits for you.
  "needs-you": [
    [659.25, 0, 0.16],
    [880, 0.15, 0.24],
  ],
  // Three notes of a major chord going up: done.
  finished: [
    [523.25, 0, 0.14],
    [659.25, 0.11, 0.14],
    [783.99, 0.22, 0.26],
  ],
  // Two notes going down: something went wrong.
  failed: [
    [440, 0, 0.2],
    [329.63, 0.18, 0.3],
  ],
};

/** One note's sample at `t` seconds into it. */
function note(hertz, t, length) {
  const attack = Math.min(1, t / 0.008);
  const tail = Math.exp((-5 * t) / length);
  const wave = Math.sin(2 * Math.PI * hertz * t) + 0.2 * Math.sin(4 * Math.PI * hertz * t);
  return attack * tail * wave;
}

/** A tone as 16-bit samples. */
function samples(notes) {
  const end = Math.max(...notes.map(([, start, length]) => start + length));
  const out = new Int16Array(Math.ceil(end * RATE));
  for (let i = 0; i < out.length; i += 1) {
    const at = i / RATE;
    let sum = 0;
    for (const [hertz, start, length] of notes)
      if (at >= start && at < start + length) sum += note(hertz, at - start, length);
    out[i] = Math.round(Math.max(-1, Math.min(1, 0.45 * sum)) * 32_767);
  }
  return out;
}

/** The bytes of a WAV file holding these samples. */
function wav(pcm) {
  const bytes = Buffer.alloc(44 + pcm.length * 2);
  bytes.write("RIFF", 0, "ascii");
  bytes.writeUInt32LE(36 + pcm.length * 2, 4);
  bytes.write("WAVEfmt ", 8, "ascii");
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(RATE, 24);
  bytes.writeUInt32LE(RATE * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36, "ascii");
  bytes.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i += 1) bytes.writeInt16LE(pcm[i], 44 + i * 2);
  return bytes;
}

/** Every tone by its name, as the bytes of its file. */
export function tones() {
  return Object.fromEntries(
    Object.entries(NOTES).map(([name, notes]) => [name, wav(samples(notes))]),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = join(dirname(fileURLToPath(import.meta.url)), "ui", "tones");
  mkdirSync(folder, { recursive: true });
  for (const [name, bytes] of Object.entries(tones())) {
    writeFileSync(join(folder, `${name}.wav`), bytes);
    console.log(`${name}.wav: ${bytes.length} bytes`);
  }
}
