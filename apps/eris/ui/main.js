// The Eris surface: her status pose, and a conversation typed to her. The runtime switches the pose
// with the `state` command, for example runtime.apps.command("endue.eris", "state", "thinking").
import { defineUiApp } from "@endue-ai/app-sdk";
import { conversationSearch } from "./search.js";
import { REDUCED, WISP } from "./soul-text.js";
import { Talk } from "./talk.js";
import { Timeline } from "./timeline.js";

export const STATES = ["idle", "listening", "thinking", "done", "heads-up", "oops"];
const LABELS = {
  idle: "Eris is idle",
  listening: "Eris is listening",
  thinking: "Eris is thinking",
  done: "Eris is done",
  "heads-up": "Eris has a heads-up",
  oops: "Something went wrong",
};

function show(state) {
  if (!STATES.includes(state)) return;
  const pose = document.getElementById("pose");
  pose.dataset.state = state;

  document.getElementById("label").textContent = LABELS[state];
}

defineUiApp({
  async mount({ bridge, commands, state }) {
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
    history = await conversationSearch({ bridge, commands }, (prompt, answer) =>
      talk.showExchange(prompt, answer),
    );
    talk.start();
    document.getElementById("say").inert = false;
  },
});
