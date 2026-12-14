/**
 * Her local and system voices through the desk's own output (ADR 0759, amending ADR 0610). The
 * shell sends each piece of her line as the local voice makes it, or the whole line in pieces once
 * the Mac's system voice has rendered it, and the core plays them: an echo ear then hears the person
 * past her voice, so they can cut in on these voices as on endue AI's. The line is over when the
 * core says so (audio.played): done, hushed, or cut with the words that cut her.
 */
import type { Speech } from "./talk-types";
import type { CutSpeech, VoiceOutHost } from "./voice-out";

/** A piece of her line as the shell sends it: base64 of mono LINEAR16, and its rate. */
export type Piece = (pcm: string, rate: number) => void;

/** The rate the local voice makes her voice at, until a piece says otherwise. */
const RATE = 24_000;

const samplesOf = (pcm: string) => {
  const bytes = Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0));
  return new Int16Array(bytes.buffer, 0, bytes.length >> 1);
};

let lines = 0;

/**
 * One line saying `text`, made by `make`: it starts the shell's voice and hands it `piece` for each
 * piece the shell sends. Its `done` resolves once the shell has sent them all, and fails when the
 * line could not be said; its `stop` stops the shell making the rest. Nothing sent and a failure:
 * the line fails, so whoever said it can try another voice. Where the desk cannot play her first
 * piece, the line is said by `instead` (the shell playing it itself), so she is never quiet.
 */
export function pipedLine(
  out: VoiceOutHost,
  text: string,
  make: (piece: Piece) => Speech,
  instead?: () => Speech,
): CutSpeech {
  const line = `eris-piped-${++lines}`;
  const cuts: ((heard: string) => void)[] = [];
  let ended = false;
  let sent = false;
  /** A piece reached the desk. */
  let played = false;
  let other: Speech | null = null;
  let rate = RATE;
  let queued: Promise<void> = Promise.resolve();
  let shell: Speech | null = null;
  /** The shell has sent the whole line: nothing of it is left to stop there. */
  let made = false;
  let finish: () => void = () => {};
  let fail: (error: unknown) => void = () => {};
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const end = () => {
    ended = true;
    off();
    if (!made) shell?.stop();
  };
  const off = out.onPlayed((played) => {
    if (played.line !== line || ended) return;
    end();
    if (played.reason === "cut") for (const cut of cuts) cut(played.heard ?? "");
    finish();
  });
  // Pieces go one after another, in the order they came; none once the line is over.
  const send = (samples: Int16Array, last: boolean) => {
    const first = !sent;
    sent = true;
    queued = queued
      .then(async () => {
        if (ended) return;
        await out.play(line, samples, rate, last, first ? text : undefined);
        played = true;
      })
      .catch((error: unknown) => {
        if (ended) return;
        end();
        if (played || !instead) return fail(error);
        // The desk could not play her: the shell says the line itself.
        try {
          other = instead();
          other.done.then(finish, fail);
        } catch (failed) {
          fail(failed);
        }
      });
  };
  try {
    shell = make((pcm, at) => {
      if (ended) return;
      rate = at;
      send(samplesOf(pcm), false);
    });
  } catch (error) {
    end();
    fail(error);
  }
  void shell?.done.then(
    () => {
      made = true;
      if (ended) return;
      if (sent) return send(new Int16Array(0), true);
      end();
      finish();
    },
    (error: unknown) => {
      made = true;
      if (ended) return;
      // What the shell sent is said; a line it sent nothing of fails.
      if (sent) return send(new Int16Array(0), true);
      end();
      fail(error);
    },
  );
  return {
    done,
    waitForEnd: true,
    stop() {
      other?.stop();
      if (ended) return;
      end();
      finish();
      if (sent) void out.hush().catch(() => {});
    },
    onCut(listener) {
      cuts.push(listener);
    },
  };
}
