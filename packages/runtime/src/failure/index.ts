/**
 * A failure in one of the desk's own windows: the kit's error panel (`docs/design/errors.md`, ADR
 * 0932), as an app's page draws it, so that a space the desk cannot read and a file an app cannot
 * read are said alike. The sheet and the words are the kit's; `failure.css` has what a page takes
 * from base.css and the desk's own windows do not have.
 */
import "@endue-ai/ui/errors.css";
import "./failure.css";
import { type ErrorPanel, errorPanel } from "@endue-ai/ui";

export { type ErrorPanel, failureWords, reported, showError, showStatus } from "@endue-ai/ui";

/** A new panel that says `panel`, for a view that draws itself anew (`render`). */
export const failure = (panel: ErrorPanel): HTMLElement => errorPanel(document, panel);

/** The same in one text, for a row or a narrow place. */
export const failureLine = (panel: ErrorPanel): HTMLElement =>
  errorPanel(document, { look: "compact", ...panel });
