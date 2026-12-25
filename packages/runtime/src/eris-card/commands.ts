/**
 * Her answer card's commands (ADR 0637, ADR 0875). `desk.eris.card` shows an answer as something
 * to see in her answer place under her seat (`eris-answer/`): a template's data for a quick one,
 * parts composed for a detailed one; in a turn it becomes that turn's answer, in place of the one
 * her words made. `desk.eris.card.keep` keeps the answer on screen (or the last card, from the
 * last 10 minutes) as a universal view (`~/.desk/views/eris.<slug>.yaml`) when the person asks
 * for it in words, and opens it with a notice and Undo; `desk.eris.card.remove` is that Undo, for
 * the views this session kept. `desk.eris.card.update` changes an answer on screen in place: a
 * part set, taken out or added (ADR 0890). They fall under `desk.eris.*`, which Eris runs without
 * a scope prompt (ADR 0296). The card follows the one sharing rule (ADR 0632): while `showsOverApps` is
 * false her place does not show, though the card can still be kept.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { showsOverApps } from "../attention/state";
import type { AgentSpec } from "../commands";
import { KEEP as KEPT } from "../eris-answer/answers";
import { BLOCK_TYPES } from "../eris-answer/blocks";
import { answerHub } from "../eris-answer/hub";
import { PARTS_SAID } from "../eris-answer/parts";
import { patched, readChange } from "../eris-answer/patch";
import { DATA, TEMPLATES } from "../eris-answer/templates";
import { freeId } from "../propose/names";
import type { ShellCtx } from "../shell/context";
import { cardText } from "./copy";
import { type Card, keptView, LIMITS, readCard, SECONDS, USUAL } from "./model";

export const CARD = "desk.eris.card";
export const UPDATE = "desk.eris.card.update";
export const KEEP = "desk.eris.card.keep";
export const REMOVE = "desk.eris.card.remove";
/** How long the last card can still be kept after it showed. */
export const KEEP_MS = 10 * 60_000;
const VIEWS = { permission: "view:manage" } as const;

type Core = Pick<BridgeClient, "call">;

const text = (most: number, description?: string) => ({
  type: "string",
  maxLength: most,
  ...(description ? { description } : {}),
});

const templates = TEMPLATES.map((name) => `${name} ${DATA[name]}`).join("; ");
const FORMULAS =
  'A slider or a stepper names a number the person changes (name: a word like months). The value of a stat, a row, a table cell, a progress bar or a chart entry may then be a formula, text that starts with = over those names: "=monthly * months", with + - * / % ^, ( ), < > <= >= == != and min, max, round, floor, ceil, abs, sqrt, if. The numbers and charts follow the slider at once, with no new turn: use them when the person may want to try other values (a budget, a loan, a recipe for more people). A chart may draw formulas over a range in place of entries: each {name, from, to, step?, unit?} and lines [{group?, value: formula over that name}], up to 5.';

export const CARD_TOOL: AgentSpec = {
  description: `Show your answer as something to see, in your answer place under your seat on the desk. Every answer of yours is shown. Answering only in words, the desk lays out your words as you say them: the first sentence leads, numbered lines become steps, "- [ ]" lines a checklist, "label: value" lines rows, a Markdown table a table. A quick answer may hold one of the parts below among its words, with no call: a fence named part around the part as JSON, as in blocks (\`\`\`part {"type":"chart","kind":"bar","highlight":"Tue","entries":[{"title":"Mon","value":3},{"title":"Tue","value":5}]} \`\`\`, the fence marks on lines of their own). It is drawn as you write it and is not read aloud. So for a quick answer write it that way and do not call this. Call it when the answer is data, a choice, or more than a few lines, and then say only one or two sentences: the card holds the rest. Quick: template and data, one common shape in few words: ${templates}. Every template also takes headline (the answer in one sentence) and actions ([{title, say}], up to 3 next lines the person sends with a press). Detailed: blocks, composed from parts in order (up to 12, a lead first): ${PARTS_SAID}. ${FORMULAS} A chart shows only values you were given or looked up, never a guess: name where they are from in its source, and in highlight the x your answer is about (its title or start), which stands out while the others step back. The person can page back through your last ${KEPT} answers, drag one out to a window of its own, tick boxes, go through steps, pick choices, move sliders and press an x position of a chart to pick it; what they see and did comes with their next line. It stays open ${USUAL.template} seconds for a template and ${USUAL.blocks} for blocks (seconds: ${SECONDS.least}-${SECONDS.most}), longer while the person points at it, and until they fold it once they act in it. When the person asks to keep it, call ${KEEP}. A part of blocks that does not read is left out and named in dropped, with the others shown: put it right with ${UPDATE}, not with a new card. While the screen is shared it is not shown (shown: false); it can still be kept.`,
  args: {
    type: "object",
    properties: {
      title: text(LIMITS.title, "A few words naming the answer, for the row of past answers."),
      template: { type: "string", enum: [...TEMPLATES] },
      data: { type: "object", description: "The template's data." },
      blocks: {
        type: "array",
        minItems: 1,
        maxItems: 12,
        items: {
          type: "object",
          properties: { type: { type: "string", enum: [...BLOCK_TYPES] } },
          required: ["type"],
        },
      },
      text: text(LIMITS.text, "Markdown: paragraphs, **bold**, `code`."),
      table: {
        type: "object",
        properties: {
          columns: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: LIMITS.columns,
          },
          rows: {
            type: "array",
            maxItems: LIMITS.rows,
            items: { type: "array", items: { type: ["string", "number", "null"] } },
          },
        },
        required: ["columns", "rows"],
        additionalProperties: false,
      },
      chart: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["bar", "line", "sparkline"] },
          unit: text(20, "What the values count: mm, KRW, steps."),
          source: text(120, "Where the values are from and as of when: KMA, 22 Dec 09:00."),
          highlight: text(200, "The x the answer is about, as its entry gives it: it stands out."),
          entries: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              properties: {
                title: text(200, "The x: a label such as Mon."),
                start: {
                  type: "string",
                  description: "The x as a time (RFC 3339), instead of title.",
                },
                group: text(200, "The series the value belongs to."),
                value: { type: ["number", "string"], description: "A number, or a formula." },
              },
              required: ["value"],
              additionalProperties: false,
            },
          },
          each: { type: "object", description: "A range to draw lines over, in place of entries." },
          lines: { type: "array", maxItems: 5, items: { type: "object" } },
        },
        additionalProperties: false,
      },
      seconds: { type: "integer", minimum: SECONDS.least, maximum: SECONDS.most },
    },
    additionalProperties: false,
  },
  readOnly: true,
};

export const UPDATE_TOOL: AgentSpec = {
  description: `Change an answer of yours that is on screen, in place, with no new answer: set puts a new part where one stands, remove takes parts out, append adds parts at its end. Parts are numbered from 0 in the order shown, as the parts list ${CARD} answered with. Use it to put right a part ${CARD} left out (dropped), or when the person asks to change one thing in an answer ("make that a table", "add next week"); what they did in the other parts stays, and those parts are not drawn again. A part is written as in ${CARD}'s blocks. answer is another answer's position, as the desk's snapshot numbers them; without it, the one in your answer place.`,
  args: {
    type: "object",
    properties: {
      answer: { type: "integer", minimum: 1, maximum: KEPT },
      title: text(LIMITS.title),
      set: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          properties: {
            index: { type: "integer", minimum: 0 },
            block: {
              type: "object",
              properties: { type: { type: "string", enum: [...BLOCK_TYPES] } },
              required: ["type"],
            },
          },
          required: ["index", "block"],
          additionalProperties: false,
        },
      },
      remove: { type: "array", maxItems: 12, items: { type: "integer", minimum: 0 } },
      append: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          properties: { type: { type: "string", enum: [...BLOCK_TYPES] } },
          required: ["type"],
        },
      },
    },
    additionalProperties: false,
  },
  readOnly: true,
};

export const KEEP_TOOL: AgentSpec = {
  description: `Keep the answer on screen in Eris's answer place (else the last card she showed, in the last 10 minutes) as a view the person can open again: saved as ~/.desk/views/eris.<name>.yaml and opened with Undo. Call it only when the person asks to keep or save the answer; title renames it.`,
  args: { type: "object", properties: { title: text(LIMITS.title) }, additionalProperties: false },
};

export function mountErisCard(ctx: ShellCtx, core: Core): () => void {
  const commands = ctx.runtime?.commands;
  const hub = answerHub(ctx);
  const lang = () => ctx.store.get().lang;
  let last: { card: Card; at: number } | null = null;
  const kept = new Set<string>();
  const hidden = () => !!ctx.attention && !showsOverApps(ctx.attention.now());

  const show = async (args: unknown) => {
    const card = readCard(args);
    last = { card, at: ctx.wall() };
    const title = card.title || cardText(lang(), "untitled");
    const id = hub.show({ title, blocks: card.blocks, tier: card.tier, seconds: card.seconds });
    // A part that did not read is left out and said, so she can put it right in place.
    const left = card.dropped?.length
      ? {
          dropped: card.dropped,
          fix: `${UPDATE} puts a part right in place; the others are on screen.`,
        }
      : {};
    if (hidden())
      return {
        shown: false,
        why: "The screen is shared, so the answer place does not show; it can be kept.",
        ...left,
      };
    return {
      shown: true,
      answer: hub.answers.position(id),
      seconds: card.seconds,
      parts: card.blocks.map((block) => block.type),
      ...left,
    };
  };

  /** A change to the answer in her place, or to the one at `answer`, in place. */
  const update = async (args: unknown) => {
    const given = (args ?? {}) as { answer?: unknown; title?: unknown };
    const { answers } = hub;
    const at = given.answer === undefined ? undefined : Number(given.answer);
    const answer =
      at === undefined
        ? (answers.get(answers.current) ?? answers.list.at(-1))
        : answers.list[at - 1];
    if (!answer)
      throw new Error(
        at === undefined
          ? `There is no answer on screen to change; ${CARD} shows one.`
          : `There is no answer ${at}; you keep ${answers.list.length}.`,
      );
    const next = patched(answer.blocks, answer.did, readChange(args));
    const title = typeof given.title === "string" ? given.title.trim().slice(0, LIMITS.title) : "";
    hub.changed(answer.id);
    answers.patch(answer.id, next.blocks, next.did, title || undefined);
    if (answers.current === answer.id) answers.show(answer.id);
    return {
      updated: true,
      answer: answers.position(answer.id),
      parts: next.blocks.map((block) => block.type),
    };
  };

  /** The answer the person sees in her place, as a card; else the last card she showed. */
  const toKeep = (): Card | null => {
    const answers = hub.answers;
    const seen = answers.open ? answers.get(answers.current) : undefined;
    if (seen) {
      const tier = seen.tier === "blocks" ? "blocks" : "template";
      return { title: seen.title, blocks: seen.blocks, tier, seconds: seen.seconds };
    }
    return last && ctx.wall() - last.at <= KEEP_MS ? last.card : null;
  };

  const keep = async (args: unknown) => {
    const given = (args ?? {}) as { title?: unknown };
    const card = toKeep();
    if (!card)
      throw new Error(
        "There is no card from the last 10 minutes, nor an answer on screen, to keep.",
      );
    const named = typeof given.title === "string" ? given.title.trim().slice(0, LIMITS.title) : "";
    const title = named || card.title || cardText(lang(), "untitled");
    const id = await freeId(core as BridgeClient, "eris", title, () => ctx.wall());
    const createdAt = new Date(ctx.wall()).toISOString();
    await core.call("view.save", {
      view: keptView(card, { id, title, createdAt }),
      scope: VIEWS,
    });
    kept.add(id);
    const where = `~/.desk/views/${id}.yaml`;
    const notice = {
      text: cardText(lang(), "kept", { where }),
      action: { title: cardText(lang(), "undo"), command: REMOVE, args: { id } },
    };
    // Saved either way: a desk without desk.universal still has the file.
    await Promise.resolve(commands?.run("desk.universal.open", { id, notice })).catch(() => {});
    return { id, title, where };
  };

  /** Undo of a keep, from the notice ({ id }) or the desk's undo ({ args, result }). */
  const remove = async (args: unknown) => {
    const given = (args ?? {}) as { id?: unknown; result?: { id?: unknown } };
    const id = typeof given.id === "string" ? given.id : given.result?.id;
    if (typeof id !== "string" || !kept.has(id))
      throw new Error("Only a view Eris kept from a card in this session can be removed here.");
    await Promise.resolve(commands?.run("desk.universal.close", { id })).catch(() => {});
    await core.call("view.remove", { id, scope: VIEWS }).catch((error: { code?: string }) => {
      if (error.code !== "not_found") throw error;
    });
    kept.delete(id);
    return { removed: id };
  };

  if (!commands) return () => {};
  const offs = [
    commands.define(CARD, {
      title: () => cardText(lang(), "cmdCard"),
      owner: "desk",
      keywords: ["eris", "card", "chart", "table", "show", "카드", "차트", "표"],
      run: show,
      agent: CARD_TOOL,
    }),
    commands.define(UPDATE, {
      title: () => cardText(lang(), "cmdUpdate"),
      owner: "desk",
      keywords: ["eris", "card", "answer", "change", "fix", "답", "카드", "고쳐"],
      run: update,
      agent: UPDATE_TOOL,
    }),
    commands.define(KEEP, {
      title: () => cardText(lang(), "cmdKeep"),
      owner: "desk",
      keywords: ["eris", "card", "keep", "save", "view", "남겨", "저장", "뷰"],
      run: keep,
      agent: KEEP_TOOL,
      undo: REMOVE,
    }),
    commands.define(REMOVE, {
      title: () => cardText(lang(), "cmdRemove"),
      owner: "desk",
      keywords: ["eris", "card", "remove", "undo"],
      run: remove,
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}
