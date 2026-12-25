// The Eris surface: her status pose and the conversation she goes on in (Now), and every
// conversation the core keeps (Conversations, ADR 0575). The runtime switches the pose with the
// `state` command, for example runtime.apps.command("endue.eris", "state", "thinking"); the desk
// opens the Conversations tab at one with `endue.eris.conversations` ({ conversation: id | "current" }).
import { defineUiApp } from "@endue-ai/app-sdk";
import "@endue-ai/ui";
import { mountConversations } from "./conversations.js";
import { label, t, useMessages } from "./say.js";
import { REDUCED, WISP } from "./soul-text.js";
import { clearOwnSearch } from "./store.js";
import { mountTabs } from "./tabs.js";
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
  async mount({ bridge, commands, state, messages, settings }) {
    useMessages(messages);
    await messages.ready;
    label(document);
    show(state.get()?.pose ?? "idle");
    commands.on("state", (next) => {
      show(String(next));
      state.set({ ...state.get(), pose: String(next) });
    });
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const talk = new Talk({
      doc: document,
      bridge,
      commands,
      state,
      timeline: new Timeline(),
      show,
      style: reduced ? REDUCED : WISP,
      reduced,
    });
    const conversations = mountConversations({ doc: document, bridge, commands, settings });
    /** What the desk asked the Conversations tab to show, for the next time it shows. */
    let asked;
    const tabs = mountTabs(document, (name) => {
      if (name === "now") void talk.recall();
      else {
        void conversations.show(asked);
        asked = undefined;
      }
    });
    commands.on("endue.eris.conversations", (args) => {
      asked = args && typeof args === "object" ? args : undefined;
      tabs.show("conversations");
    });
    messages.onChange(() => {
      label(document);
      show(posed);
      talk.words();
      conversations.words();
    });
    // Before #1156 the page published its exchanges to the palette; the core's index has them now.
    void clearOwnSearch(bridge).catch(() => {});
    talk.start();
    void talk.recall();
    document.getElementById("say").inert = false;
  },
});
