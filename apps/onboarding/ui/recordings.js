// Eris's recorded first-run lines: one packaged WAV per line and language, `recordings/<lang>-<id>.wav`
// with the message id's dots as dashes (`ko-say-ask.wav`), so the shell's player can name it too.
// A line with a name or a time in it is recorded without either (its `.plain` sibling); the caption
// shows the name, the voice never says it.
import { language, t } from "./words.js";

/** Every message id Eris says aloud in the first run. */
export const RECORDED = [
  "greeting.hello",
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
export const LANGUAGES = ["en", "ko"];

/** The file name (without `.wav`) of message `id` in `lang`. */
export const keyOf = (lang, id) => `${lang}-${id.replaceAll(".", "-")}`;

/** The recording of `text` in the words' language now, or undefined when none says it. */
export function recordingOf(text) {
  const lang = language();
  const id = RECORDED.find((recorded) => t(recorded) === text);
  return id ? keyOf(lang, id) : undefined;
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

/**
 * Keep the order of a scene's lines. Only the current turn can advance the queue.
 * @param {Pick<import("@endue-ai/app-sdk").AppContext["commands"], "run"> | undefined} commands
 * @param {(url: string) => Pick<HTMLAudioElement, "play" | "pause"> & Partial<Pick<HTMLAudioElement, "onended" | "onerror">>} [make]
 */
export function recordedVoice(commands, make = (url) => new Audio(url), enable = enableNarration) {
  const queue = [];
  let active;
  function next() {
    if (active || !queue.length) return;
    const key = queue.shift();
    const clip = make(new URL(`./recordings/${key}.wav`, import.meta.url).href);
    const turn = { clip, id: crypto.randomUUID(), native: false, dismiss: () => {} };
    active = turn;
    const finish = () => {
      if (active !== turn) return;
      turn.dismiss();
      active = undefined;
      next();
    };
    clip.onended = clip.onerror = finish;
    void clip.play().catch(async (error) => {
      // A fresh Chromium profile can block audible media before the person has touched the desk.
      if (active !== turn) return;
      if (error?.name === "NotAllowedError") {
        if (commands) {
          turn.native = true;
          try {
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
            void clip.play().catch(finish);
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
      const turn = active;
      active = undefined;
      if (!turn) return;
      turn.dismiss();
      turn.clip.pause();
      if (turn.native)
        void commands.run("desk.eris.play-recording", { id: turn.id }).catch(() => {});
    },
    speak(text) {
      const key = recordingOf(text);
      if (key) {
        queue.push(key);
        next();
      }
    },
  };
}
