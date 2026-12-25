// What Docs' answer to Eris and agents showed (ADR 0760): the pages on screen when the read took
// the whole document on screen, and one line in the desk's language. A part of a long document,
// or another document, has its line and no place: the pages on screen may hold other text.
import { answerWith, gistOf } from "@endue-ai/app-sdk";

/**
 * @param {{ pages?(): import("@endue-ai/bridge").CmdFocus | undefined,
 *   t: import("@endue-ai/app-sdk").AppMessages["t"] }} deps
 */
export function shownBy({ pages, t }) {
  /**
   * endue.docs.read.
   * @template {{ title: string, from: number, more: boolean }} A
   * @param {A} answer @param {boolean} onScreen
   */
  return (answer, onScreen) => {
    const whole = answer.from === 0 && !answer.more;
    return answerWith(answer, {
      focus: whole && onScreen ? pages?.() : undefined,
      gist: gistOf(t(whole ? "gist.read" : "gist.readPart", { title: answer.title })),
    });
  };
}
