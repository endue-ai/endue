/**
 * Where every answer of hers becomes something to see (ADR 0875). Each turn's words are laid out
 * as they come (`auto.ts`), with no wait and no extra call; a card she shows with
 * `desk.eris.card` (a template's data, or parts she composed) takes that answer's place in the
 * same turn, so one turn leaves one answer. Answers outside a turn (subtitles' summary, what she
 * says on the person's return) come as cards. The desk's shell holds one hub; her answer place
 * (`place.ts`) draws it, and the snapshot of the desk says what of it the person sees (`seen.ts`).
 */
import type { ShellCtx } from "../shell/context";
import { Answers, type Tier } from "./answers";
import { autoBlocks, titleOf } from "./auto";
import type { Block } from "./blocks";
import { isSpoken } from "./spoken";

/** How long an answer stays open untouched, by how it was made; a touched one stays. */
export const SECONDS: Record<Tier, number> = { words: 20, template: 30, blocks: 60 };
/** The parts her words alone make; any other is one she composed in a fence among them. */
const WORDS = new Set<Block["type"]>(["lead", "text", "list", "steps", "checklist"]);
/** An answer of her words stays as long as words do, or as a card's while it holds a part of hers. */
const secondsOf = (blocks: readonly Block[]) =>
  blocks.some((block) => !WORDS.has(block.type) && !isSpoken(block))
    ? SECONDS.template
    : SECONDS.words;
/** How often her words, as they come, lay the answer out again. */
const LAYOUT_MS = 80;
/** Turns that ended this way say why on her card; their words make no answer of their own. */
const NO_ANSWER = new Set(["no_brain", "signed_out", "read_only", "failed"]);

export interface Shown {
  title: string;
  blocks: Block[];
  tier: Exclude<Tier, "words">;
  seconds: number;
}

export interface TurnVisual {
  answer(soFar: string): void;
  end(reply: { text: string; reason?: string }): void;
}

export interface AnswerHub {
  readonly answers: Answers;
  /** A card she or the desk shows: in the turn going on, that turn's answer. */
  show(card: Shown): string;
  /** A turn of `line` begins; its words become its answer unless a card comes. */
  turn(line: string): TurnVisual;
  /** The turn whose answer is `id`, while it is the newest. */
  ofNewestTurn(id: string | null): boolean;
  /** Answer `id` was changed in place: her turn's words no longer lay it out again. */
  changed(id: string): void;
}

const hubs = new WeakMap<object, AnswerHub>();

/** The one hub of this shell, for the turns, the card's commands and the answer place. */
export function answerHub(ctx: Pick<ShellCtx, "store">): AnswerHub {
  let hub = hubs.get(ctx.store);
  if (!hub) {
    hub = createHub();
    hubs.set(ctx.store, hub);
  }
  return hub;
}

interface Turn {
  key: number;
  line: string;
  id: string | null;
  card: boolean;
  said: string;
  timer: ReturnType<typeof setTimeout> | undefined;
}

function createHub(): AnswerHub {
  const answers = new Answers();
  let turns = 0;
  let now: Turn | null = null;

  const layout = (t: Turn) => {
    t.timer = undefined;
    if (t.card || !t.said.trim()) return;
    const blocks = autoBlocks(t.said);
    if (!blocks.length) return;
    const seconds = secondsOf(blocks);
    if (t.id && answers.get(t.id)) answers.update(t.id, { blocks, seconds });
    else
      t.id = answers.add({
        title: titleOf(t.line, blocks),
        blocks,
        tier: "words",
        turn: t.key,
        seconds,
      }).id;
  };

  return {
    answers,
    show(card) {
      const t = now;
      if (t && t.id && answers.get(t.id)) {
        t.card = true;
        answers.update(t.id, { ...card });
        answers.show(t.id);
        return t.id;
      }
      const made = answers.add({ ...card, ...(t ? { turn: t.key } : {}) });
      if (t) {
        t.card = true;
        t.id = made.id;
      }
      return made.id;
    },
    turn(line) {
      const t: Turn = { key: ++turns, line, id: null, card: false, said: "", timer: undefined };
      if (now?.timer) clearTimeout(now.timer);
      now = t;
      const mine = () => now === t;
      return {
        answer(soFar) {
          if (!mine() || t.card) return;
          t.said = soFar;
          t.timer ??= setTimeout(() => layout(t), LAYOUT_MS);
        },
        end(reply) {
          if (t.timer) clearTimeout(t.timer);
          t.timer = undefined;
          if (!mine() || t.card) return;
          if (reply.reason && NO_ANSWER.has(reply.reason) && !t.id) return;
          if (reply.text.trim()) t.said = reply.text;
          layout(t);
        },
      };
    },
    changed(id) {
      if (now?.id === id) now.card = true;
    },
    ofNewestTurn(id) {
      const answer = answers.get(id);
      return !!answer && answer.turn !== undefined && answer.turn === now?.key;
    },
  };
}
