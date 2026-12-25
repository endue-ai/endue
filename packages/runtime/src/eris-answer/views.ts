/**
 * Each answer drawn once (ADR 0875): one element per answer, moved between her place and a window
 * of its own rather than drawn again, so a box ticked or a step on stays where the person left it.
 * When an answer's parts change (her words still coming, a card in their place, a change to one
 * part), only the parts that differ are drawn anew, each in its place; the others keep their
 * element and what it holds, a chart draws its new values itself (ADR 0894), and a part that is new
 * at the end settles in (ADR 0890). An answer that goes takes its element along. A press that sends a line goes to her as the person's own
 * words (`typeLine`).
 */
import { typeLine } from "../eris/lines";
import type { ShellCtx } from "../shell/context";
import { h } from "../shell/dom";
import type { Answer, Answers, Tier } from "./answers";
import { redrawChart } from "./chart";
import { partWords } from "./copy";
import { type Hooks, renderPart } from "./render";
import { type Vars, varsOf } from "./resolve";

export interface Views {
  of(answer: Answer): HTMLElement;
  dispose(): void;
}

/** An answer's element and what it was last drawn from. */
interface Drawn {
  el: HTMLElement;
  /** Its sliders and steppers by name, for as long as the element lives. */
  vars: Vars;
  /** Each part as it was drawn, to tell the ones that changed. */
  keys: string[];
  tier: Tier | null;
  lang: string;
}

export function answerViews(ctx: Pick<ShellCtx, "store">, answers: Answers): Views {
  const drawn = new Map<string, Drawn>();
  const draw = (answer: Answer, d: Drawn) => {
    const lang = ctx.store.get().lang;
    const hooks: Hooks = {
      words: partWords(lang),
      locale: lang,
      vars: d.vars,
      did: (part, value) => answers.did(answer.id, part, value),
      say: (line) => void typeLine(ctx.store, line).catch(() => {}),
    };
    // Another kind of answer (a card in place of her words) or another language: every part anew.
    const anew = d.tier !== answer.tier || d.lang !== lang;
    const first = d.tier === null;
    d.vars.reset(answer.blocks, answer.did);
    const keys = answer.blocks.map((block) => JSON.stringify(block));
    answer.blocks.forEach((block, i) => {
      const old = d.el.children[i];
      if (!anew && old && d.keys[i] === keys[i]) return;
      // A chart whose values changed is the same chart: its marks glide to where they stand now.
      if (!anew && old && block.type === "chart" && redrawChart(old, block, answer.did)) return;
      const part = renderPart(block, answer.did, hooks, d.vars, String(i));
      // A part past the ones that were there settles in; one drawn again in its place does not.
      if (!first && !anew && i >= d.keys.length) part.dataset.fresh = "";
      if (old) old.replaceWith(part);
      else d.el.append(part);
    });
    while (d.el.children.length > answer.blocks.length) d.el.lastElementChild?.remove();
    d.el.dataset.tier = answer.tier;
    Object.assign(d, { keys, tier: answer.tier, lang });
  };
  const drop = (id: string) => {
    drawn.get(id)?.el.remove();
    drawn.delete(id);
  };
  const off = answers.onChange((change, id) => {
    const d = id ? drawn.get(id) : undefined;
    const answer = answers.get(id);
    if (change === "updated" && d && answer) draw(answer, d);
    if (change === "removed" && id) drop(id);
  });
  // An answer that left the list (past the ones kept) leaves its element too.
  const sweep = () => {
    for (const id of [...drawn.keys()]) if (!answers.get(id)) drop(id);
  };
  const offSweep = answers.onChange((change) => change === "added" && sweep());
  return {
    of(answer) {
      let d = drawn.get(answer.id);
      if (!d) {
        d = {
          el: h("div", { class: "desk-answer" }),
          vars: varsOf(answer.blocks, answer.did),
          keys: [],
          tier: null,
          lang: "",
        };
        draw(answer, d);
        drawn.set(answer.id, d);
      }
      return d.el;
    },
    dispose() {
      off();
      offSweep();
      for (const id of [...drawn.keys()]) drop(id);
    },
  };
}
