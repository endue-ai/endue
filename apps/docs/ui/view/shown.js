// Where Docs' pages lie on screen, for an answer's focus (ADR 0760): the page bodies that show in
// the scrolling view, cut where it scrolls them away. The pages' own text is never covered: the
// desk marks these regions from outside the window.
import { focusOn } from "@endue-ai/app-sdk";

/** The page bodies on screen, as a read's focus. @param {Document} doc */
export const pagesShown = (doc) => () =>
  focusOn(doc.querySelectorAll("#sheet .page-body"), "read", {
    within: doc.getElementById("desk"),
  });
