// Git and Git Studio open each other: the header's button runs the desk's desk.apps.open, as the
// launcher does, so Git Studio turns on when it is off and comes forward when it is open.

import { Said } from "./words.js";

/** The app the button opens. */
export const STUDIO = "endue.git-studio";

/**
 * Open Git Studio. A refusal is said in Git's words, with the desk's reason.
 * @param {Pick<import("@endue-ai/app-sdk").AppContext["commands"], "run">} commands
 */
export async function openStudio(commands) {
  try {
    await commands.run("desk.apps.open", { app: STUDIO });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Said("openStudio", `Git Studio did not open: ${reason}`, { reason });
  }
}
