// Agents and Local agents are a pair (ADR 0112): the header's quiet button opens Local agents
// through desk.apps.open, as the launcher does, which turns the app on when it is off. A failure
// is said on the status line and the page stays where it was.

import { t, wording } from "./say.js";

/** The pair's other app. */
export const PAIR = "endue.local-agents";

/**
 * @param {{ commands: { run(id: string, args?: unknown): Promise<unknown> } }} ctx
 * @param {(text: string) => void} say
 * @returns {Promise<void>}
 */
export const openPair = (ctx, say) =>
  Promise.resolve()
    .then(() => ctx.commands.run("desk.apps.open", { app: PAIR }))
    .then(
      () => undefined,
      (error) => say(t("notice.pairFailed", { why: wording(error) })),
    );
