// Eris's recorded first-run lines: one packaged WAV per line and language, `recordings/<lang>-<id>.wav`
// with the message id's dots as dashes (`ko-say-ask.wav`), so the shell's player can name it too.
// A line with a name or a time in it is recorded without either (its `.plain` sibling); the caption
// shows the name, the voice never says it. So is her greeting: the caption spells E. R. I. S., her
// voice says only her name.
import { SPOKEN, spoken, t } from "./words.js";

/** Every message id Eris says aloud in the first run. */
export const RECORDED = [
  "greeting.hello.plain",
  "greeting.name",
  "greeting.desk",
  "say.microphone",
  "say.listening",
  "say.typing",
  "say.ask",
  "say.again",
  "say.nice.plain",
  "say.yours.plain",
  "say.signIn",
  "say.patient",
  "say.success",
  "say.fresh",
  "say.failure",
  "say.region",
  "say.local",
  "say.desk",
  "say.world",
  "say.chosen",
  "say.team",
  "say.waiting",
  "say.edge",
  "say.work",
  "say.built",
  "say.discord.plain",
  "say.keep",
  "say.saved.plain",
  "say.tour",
  "say.hey",
  "say.still",
  "say.offline",
  "say.offlineTask",
  "say.brief",
  "say.resume",
  "say.welcome.morning.plain",
  "say.welcome.afternoon.plain",
  "say.welcome.evening.plain",
  "fail.denied",
  "fail.slowDown",
  "fail.unavailable",
  "fail.suspended",
  "fail.pendingApproval",
  "fail.regionUnavailable",
];

/** The languages the recordings ship in. */
export const LANGUAGES = SPOKEN;

/** The file name (without `.wav`) of message `id` in `lang`. */
export const keyOf = (lang, id) => `${lang}-${id.replaceAll(".", "-")}`;

/** The recording of `text`, a line in the words' language now, or undefined when none says it. */
export function recordingOf(text) {
  const id = RECORDED.find((recorded) => t(recorded) === text);
  return id ? keyOf(spoken(), id) : undefined;
}

// Browsers that require a gesture and have no native player can still start the recorded tour.
function enableNarration(resume) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn quiet desk-btn desk-btn-quiet";
  button.id = "enable-narration";
  button.textContent = t("narration.play");
  button.addEventListener("click", resume, { once: true });
  document.getElementById("root")?.append(button);
  return () => button.remove();
}

/** After a line she rests this long before the next one, as a person draws breath. */
export const PAUSE_MS = 450;

/**
 * Keep the order of a scene's lines, with a breath between two. Only the current turn can advance
 * the queue. `hooks.started(key)` runs when a clip is heard, so her body moves with it;
 * `hooks.stopped()` when one is cut short.
 * @param {Pick<import("@endue-ai/app-sdk").AppContext["commands"], "run"> | undefined} commands
 * @param {(url: string) => Pick<HTMLAudioElement, "play" | "pause"> & Partial<Pick<HTMLAudioElement, "onended" | "onerror">>} [make]
 * @param {(resume: () => void) => () => void} [enable]
 * @param {{ started?(key: string): void, stopped?(): void, pause?: number }} [hooks]
 */
export function recordedVoice(
  commands,
  make = (url) => new Audio(url),
  enable = enableNarration,
  hooks = {},
) {
  const queue = [];
  const pause = hooks.pause ?? PAUSE_MS;
  let active;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let resting;
  function next() {
    if (active || resting || !queue.length) return;
    const key = queue.shift();
    const clip = make(new URL(`./recordings/${key}.wav`, import.meta.url).href);
    const turn = { clip, id: crypto.randomUUID(), native: false, dismiss: () => {} };
    active = turn;
    const finish = () => {
      if (active !== turn) return;
      turn.dismiss();
      active = undefined;
      if (pause <= 0) return next();
      resting = setTimeout(() => {
        resting = undefined;
        next();
      }, pause);
    };
    const heard = () => {
      if (active === turn) hooks.started?.(key);
    };
    clip.onended = clip.onerror = finish;
    void Promise.resolve(clip.play()).then(heard, async (error) => {
      // A fresh Chromium profile can block audible media before the person has touched the desk.
      if (active !== turn) return;
      if (error?.name === "NotAllowedError") {
        if (commands) {
          turn.native = true;
          try {
            heard();
            await commands.run("desk.eris.play-recording", { id: turn.id, key });
            finish();
            return;
          } catch {
            turn.native = false;
          }
        }
        if (active === turn) {
          turn.dismiss = enable(() => {
            if (active !== turn) return;
            turn.dismiss();
            void Promise.resolve(clip.play()).then(heard, finish);
          });
        }
        return;
      }
      finish();
    });
  }
  return {
    cancel() {
      queue.length = 0;
      clearTimeout(resting);
      resting = undefined;
      const turn = active;
      active = undefined;
      if (!turn) return;
      hooks.stopped?.();
      turn.dismiss();
      turn.clip.pause();
      if (turn.native)
        void commands.run("desk.eris.play-recording", { id: turn.id }).catch(() => {});
    },
    /** Say `text` from its recording, after the lines before it; whether one says it. */
    speak(text) {
      const key = recordingOf(text);
      if (key) {
        queue.push(key);
        next();
      }
      return key !== undefined;
    },
  };
}
