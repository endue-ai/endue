// The Local agents app: the agent programs installed on this computer (Claude Code, Codex,
// Gemini CLI, Grok CLI and others), asked through their non-interactive modes, in five views: the
// agents found, a chat, answers compared side by side, a board of tasks and the activity. It uses
// only the public SDK and bridge API, exactly as a community app would.
import { CommandFailed, defineUiApp } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { startApp } from "./app.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    await ctx.messages.ready;
    /** @type {Record<string, (...args: unknown[]) => unknown>} */
    let actions = {};
    const view = createView(document, (action, ...args) => actions[action]?.(...args));
    const cancelled = (/** @type {string} */ message) =>
      new CommandFailed("endue.local-agents.ask", "cancelled", message);
    const hidden = () => document.visibilityState === "hidden";
    const started = startApp(ctx, view, { cancelled, hidden });
    actions = started.actions;
    document.addEventListener("visibilitychange", started.app.seen);
  },
});
