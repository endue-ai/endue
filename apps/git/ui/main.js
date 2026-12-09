// The Git app: a keyboard-first front for a repository on one surface. It uses only the public SDK
// and bridge API, exactly as a community app would.
import { CommandFailed, defineUiApp } from "@endue-ai/app-sdk";
import { createGit } from "./git.js";
import { createView } from "./view.js";

defineUiApp({
  mount(ctx) {
    /** @type {Record<string, (...args: unknown[]) => unknown> | undefined} */
    let app;
    const view = createView(document, (action, ...args) => app?.[action]?.(...args), ctx.messages);
    const cancelled = (/** @type {string} */ message) =>
      new CommandFailed("endue.git.commit", "cancelled", message);
    app = /** @type {Record<string, (...args: unknown[]) => unknown>} */ (
      /** @type {unknown} */ (createGit(ctx, view, { cancelled }))
    );
  },
});
