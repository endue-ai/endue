// Keys are packaged WAV filenames. The first run's captions can include names and private details.
import { GREETING, SAY } from "./script.js";
import { FAILURES } from "./sign-in.js";

export const PERSONAL = {
  nice: "Nice to meet you.",
  yours: SAY.yours(null),
  discord: "Two meetings overlap. Would you like me to move one?",
  saved: "Saved. Ask me for this layout to bring it back.",
};

const lines = [
  ...GREETING.map((line) => ["greeting-" + line.index, line.words.map((w) => w.t).join(" ")]),
  ...Object.entries(SAY).filter(([, line]) => typeof line === "string"),
  ...Object.entries(PERSONAL),
  ...Object.entries(FAILURES).map(([key, line]) => ["account-" + key, line]),
  ...[8, 14, 20].map((hour) => ["welcome-" + hour, SAY.welcome(hour, null)]),
];
export const recordings = new Map();
for (const [key, line] of lines) {
  if (!recordings.has(line)) recordings.set(line, key);
}

// Browsers that require a gesture and have no native player can still start the recorded tour.
function enableNarration(resume) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn quiet desk-btn desk-btn-quiet";
  button.id = "enable-narration";
  button.textContent = "Play narration";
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
    const clip = make(new URL("./recordings/" + key + ".wav", import.meta.url).href);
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
      const key = recordings.get(text);
      if (key) {
        queue.push(key);
        next();
      }
    },
  };
}
