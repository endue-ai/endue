/**
 * A part among her words, drawn where her words are read as prose (ADR 0891): her turn's card and
 * her conversation, where the fence named `part` would else show as code. The parts are drawn as
 * in her answer place, a fence still open as far as it has come; what the person does in them
 * there stays there, and their buttons send nothing: her answer place is where an answer is used.
 */
import type { FenceDrawer } from "../eris/prose";
import type { Lang } from "../shell/copy";
import { h } from "../shell/dom";
import { fenceBlocks } from "./auto";
import { partWords } from "./copy";
import { renderBlocks } from "./render";

/** The drawer of `part` fences in `lang`; any other fence is left to its code block. */
export function partFence(lang: Lang): FenceDrawer {
  return (name, body, closed) => {
    if (name.toLowerCase() !== "part") return undefined;
    const blocks = fenceBlocks(body, !closed);
    if (blocks.length === 0) return null;
    return h(
      "div",
      { class: "desk-answer ea-said-parts" },
      ...renderBlocks(
        blocks,
        {},
        { words: partWords(lang), locale: lang, did: () => {}, say: () => {} },
      ),
    );
  };
}
