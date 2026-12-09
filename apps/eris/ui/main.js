// The Eris surface: her status pose, and a conversation typed to her. The runtime switches the pose
// with the `state` command, for example runtime.apps.command("endue.eris", "state", "thinking").
import { defineUiApp } from "@endue-ai/app-sdk";
import { label, t, useMessages } from "./say.js";
import { conversationSearch } from "./search.js";
import { REDUCED, WISP } from "./soul-text.js";
import { Talk } from "./talk.js";
import { Timeline } from "./timeline.js";

export const STATES = ["idle", "listening", "thinking", "done", "heads-up", "oops"];
const POSES = {
  idle: "pose.idle",
  listening: "pose.listening",
  thinking: "pose.thinking",
  done: "pose.done",
  "heads-up": "pose.headsUp",
  oops: "pose.oops",
};

/** The pose shown, so that its label can be worded again. */
let posed = "idle";

function show(state) {
  if (!STATES.includes(state)) return;
  const pose = document.getElementById("pose");
  pose.dataset.state = state;

  posed = state;
  document.getElementById("label").textContent = t(POSES[state]);
}

defineUiApp({
  async mount({ bridge, commands, state, messages }) {
    useMessages(messages);
    await messages.ready;
    label(document);
    show(state.get()?.pose ?? "idle");
    commands.on("state", (next) => {
      show(String(next));
      state.set({ ...state.get(), pose: String(next) });
    });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let history;
    const talk = new Talk({
      doc: document,
      bridge,
      commands,
      state,
      timeline: new Timeline(),
      show,
      style: reduced ? REDUCED : WISP,
      reduced,
      completed: (turn) => {
        void history?.add(turn);
      },
    });
    messages.onChange(() => {
      label(document);
      show(posed);
      talk.words();
      void history?.words();
    });
    history = await conversationSearch({ bridge, commands }, (prompt, answer) =>
      talk.showExchange(prompt, answer),
    );
    talk.start();
    document.getElementById("say").inert = false;
  },
});
