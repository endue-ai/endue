// While Eris asks (ADR 0621), an agent's approval is her question, answered in words: this app shows
// no card for it unless the person turns `approval-cards` on, and `endue.permissions.review` asks
// her question again through `desk.eris.ask-now`. A caller's permission request (perm.prompt) keeps
// its card.
import { createPermissions } from "./controller.js";
import { wireReview } from "./review.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./controller.js").View} View
 */

/** The app's setting that brings approval cards back beside her question; off by default. */
export const CARDS = "approval-cards";
/** The desk's command that puts a waiting question in front of the person again. */
export const ASK_NOW = "desk.eris.ask-now";

/**
 * Whether approval cards show, kept current with the app's setting.
 * @param {Pick<AppContext["settings"], "get" | "onChange">} settings
 */
export async function followCards(settings) {
  let on = false;
  try {
    on = (await settings.get(CARDS)) === true;
  } catch {
    on = false;
  }
  settings.onChange(({ key, value }) => {
    if (key === CARDS) on = value === true;
  });
  return () => on;
}

/**
 * The permissions app as the desk mounts it: cards for permission requests, approvals asked by Eris
 * (or carded, with the setting on), and `endue.permissions.review` answered either way.
 * @param {Parameters<typeof createPermissions>[0] & Pick<AppContext, "settings" | "commands">} ctx
 * @param {View} view
 */
export async function createAsked(ctx, view) {
  const cards = await followCards(ctx.settings);
  const app = createPermissions(ctx, view, { cards });
  wireReview(ctx, (id, alone) => {
    if (cards()) return app.review(id, alone);
    void ctx.commands.run(ASK_NOW, { approval: id }).catch(() => {});
    return true;
  });
  return app;
}
