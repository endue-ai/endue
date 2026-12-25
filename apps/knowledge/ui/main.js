// The Knowledge app: the sessions Claude Code and Codex keep on this computer, read by the
// built-in connector desk.agent-sessions, drawn as a graph of the files, tickets, pull requests and
// branches they share, with notes and agent tools (ADR 0404). Only this file imports the SDK.
import { CommandFailed, defineUiApp, startWorker } from "@endue-ai/app-sdk";
import { defineElements } from "@endue-ai/ui";
import { startApp } from "./app.js";
import { useMessages } from "./say.js";
import { createView } from "./view.js";

defineElements();

defineUiApp({
  async mount(ctx) {
    useMessages(ctx.messages);
    await ctx.messages.ready;
    /** @type {ReturnType<typeof createView> | undefined} */
    let view;
    const app = startApp(
      ctx,
      { render: (screen) => view?.render(screen) },
      { startWorker, fail: (id, code, message) => new CommandFailed(id, code, message) },
    );
    view = createView(/** @type {HTMLElement} */ (document.getElementById("app")), app.actions);
    ctx.theme.on(() => view?.retheme());
    ctx.messages.onChange(() => {
      view?.words();
      app.words();
    });
    await app.start();
  },
});
