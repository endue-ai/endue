/**
 * Her answers on the desk (ADR 0875): the hub's answers drawn in her place under her seat and in
 * the windows the person drags them out to, what of them the person sees told to her with each
 * line (`BrainDesk.answers`), and `desk.eris.answers.show`, which opens the place again on the
 * newest answer or on one by its place in the row (when the person asks to see one again).
 */
import type { AgentSpec } from "../commands";
import { provide } from "../eris-context/registry";
import type { ShellCtx } from "../shell/context";
import { KEEP } from "./answers";
import { answerText } from "./copy";
import { type Floats, mountFloats } from "./float";
import { answerHub } from "./hub";
import { mountPlace } from "./place";
import { seenOf } from "./seen";
import { answerViews } from "./views";
import "./answers.css";

export const SHOW = "desk.eris.answers.show";

export const SHOW_TOOL: AgentSpec = {
  description: `Open Eris's answer place again on one of her last ${KEEP} answers, when the person asks to see one again: position counts from 1, the oldest; without it, the newest. An answer the person moved to a window of its own comes back to the place.`,
  args: {
    type: "object",
    properties: { position: { type: "integer", minimum: 1, maximum: KEEP } },
    additionalProperties: false,
  },
  readOnly: true,
};

export function mountErisAnswers(root: HTMLElement, ctx: ShellCtx): () => void {
  const hub = answerHub(ctx);
  const { answers } = hub;
  const views = answerViews(ctx, answers);
  let floats: Floats | undefined;
  const place = mountPlace(root, ctx, hub, views, () => floats);
  floats = mountFloats(root, ctx, answers, views, () =>
    place.el.hidden ? null : place.el.getBoundingClientRect(),
  );
  const show = async (args: unknown) => {
    const given = (args ?? {}) as { position?: unknown };
    const at = typeof given.position === "number" ? given.position : answers.list.length;
    const answer = answers.list[at - 1];
    if (!answer) throw new Error(`There is no answer at ${at}; she keeps ${answers.list.length}.`);
    if (answers.isOut(answer.id)) answers.back(answer.id);
    else answers.show(answer.id);
    return { shown: answer.title, position: at, count: answers.list.length };
  };
  const offs = [
    provide(ctx.store, { answers: () => seenOf(answers) }),
    ctx.runtime?.commands?.define(SHOW, {
      title: () => answerText(ctx.store.get().lang, "cmdShow"),
      owner: "desk",
      keywords: ["eris", "answer", "again", "previous", "답", "다시", "이전"],
      run: show,
      agent: SHOW_TOOL,
    }) ?? (() => {}),
  ];
  return () => {
    for (const off of offs) off();
    floats?.dispose();
    place.dispose();
    views.dispose();
  };
}
