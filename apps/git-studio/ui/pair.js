// Git Studio and Git open each other: the header's button runs the desk's desk.apps.open, as the
// launcher does, so Git turns on when it is off and comes forward when it is open. Git opens its
// own last repository.

import { h } from "./dom.js";
import { describe, t } from "./words.js";

/** The app the button opens. */
export const GIT = "endue.git";

/** The header's quiet button; the toolbar words it again when the language changes. */
export const pairButton = (/** @type {() => void} */ onPress) =>
  h("button.desk-btn.desk-btn-quiet", { type: "button", onClick: () => onPress() }, t("pair.open"));

/**
 * What a press does: open Git, or say on the status bar why it did not open. The window stays.
 * @param {Pick<import("@endue-ai/app-sdk").AppContext["commands"], "run"> | undefined} commands
 * @param {Pick<import("./app.js").App, "say">} app
 */
export const openGit = (commands, app) => async () => {
  try {
    await commands?.run("desk.apps.open", { app: GIT });
  } catch (error) {
    app.say(t("error.openGit", { reason: describe(error) }), "danger");
  }
};
