/**
 * Her answer card's commands (ADR 0637). `desk.eris.card` shows an answer easier seen than said in
 * her card beside her; `desk.eris.card.keep` keeps the last card from the last 10 minutes as a
 * universal view (`~/.desk/views/eris.<slug>.yaml`) when the person asks for it in words, and opens
 * it with a notice and Undo; `desk.eris.card.remove` is that Undo, for the views this session kept.
 * They fall under `desk.eris.*`, which Eris runs without a scope prompt (ADR 0296). The card follows
 * the one sharing rule (ADR 0632): while `showsOverApps` is false it is not shown, and one showing
 * goes, though it can still be kept.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { showsOverApps } from "../attention/state";
import type { AgentSpec } from "../commands";
import { freeId } from "../propose/names";
import type { ShellCtx } from "../shell/context";
import { cardSlot } from "./card";
import { cardText } from "./copy";
import { type Card, keptView, LIMITS, readCard, SECONDS } from "./model";

export const CARD = "desk.eris.card";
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

export const CARD_TOOL: AgentSpec = {
  description: `Show a short-lived card beside Eris on the desk for an answer that is easier seen than said: numbers to compare, a trend, a short table. Say the answer in words too; the card shows it. Parts: title, text (Markdown), table (up to ${LIMITS.columns} columns, ${LIMITS.rows} rows) and chart (bar, line or sparkline over entries: title or start is the x, value the number, group the series, up to 5 series). It stays ${SECONDS.usual} seconds by default (seconds: ${SECONDS.least}-${SECONDS.most}), longer while the person points at it, and goes when they close it or another card comes. When the person asks to keep it, call ${KEEP}. While the screen is shared it is not shown (shown: false); the answer is said, and it can still be kept.`,
  args: {
    type: "object",
    properties: {
      title: text(LIMITS.title),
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
          entries: {
            type: "array",
            minItems: 1,
            maxItems: LIMITS.entries,
            items: {
              type: "object",
              properties: {
                title: text(LIMITS.cell, "The x: a label such as Mon."),
                start: {
                  type: "string",
                  description: "The x as a time (RFC 3339), instead of title.",
                },
                group: text(LIMITS.cell, "The series the value belongs to."),
                value: { type: "number" },
              },
              required: ["value"],
              additionalProperties: false,
            },
          },
        },
        required: ["entries"],
        additionalProperties: false,
      },
      seconds: { type: "integer", minimum: SECONDS.least, maximum: SECONDS.most },
    },
    additionalProperties: false,
  },
  readOnly: true,
};

export const KEEP_TOOL: AgentSpec = {
  description: `Keep the last card Eris showed (in the last 10 minutes) as a view the person can open again: saved as ~/.desk/views/eris.<name>.yaml and opened with Undo. Call it only when the person asks to keep or save the card; title renames it.`,
  args: { type: "object", properties: { title: text(LIMITS.title) }, additionalProperties: false },
};

export function mountErisCard(ctx: ShellCtx, core: Core): () => void {
  const commands = ctx.runtime?.commands;
  const slot = cardSlot(ctx);
  const lang = () => ctx.store.get().lang;
  let last: { card: Card; at: number } | null = null;
  const kept = new Set<string>();
  const hidden = () => !!ctx.attention && !showsOverApps(ctx.attention.now());
  // A card showing goes when the screen starts being shared; it does not come back by itself.
  const offShare = ctx.attention?.watch((state) => {
    if (!showsOverApps(state)) slot.close();
  });

  const show = async (args: unknown) => {
    const card = readCard(args);
    last = { card, at: ctx.wall() };
    if (hidden()) {
      slot.close();
      return {
        shown: false,
        why: "The screen is shared, so the card is not shown; it can be kept.",
      };
    }
    const l = lang();
    slot.show(card, { label: cardText(l, "label"), hint: cardText(l, "hint"), locale: l });
    return { shown: true, seconds: card.seconds };
  };

  const keep = async (args: unknown) => {
    const given = (args ?? {}) as { title?: unknown };
    if (!last || ctx.wall() - last.at > KEEP_MS)
      throw new Error("There is no card from the last 10 minutes to keep.");
    const named = typeof given.title === "string" ? given.title.trim().slice(0, LIMITS.title) : "";
    const title = named || last.card.title || cardText(lang(), "untitled");
    const id = await freeId(core as BridgeClient, "eris", title, () => ctx.wall());
    const createdAt = new Date(ctx.wall()).toISOString();
    await core.call("view.save", {
      view: keptView(last.card, { id, title, createdAt }),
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

  if (!commands)
    return () => {
      offShare?.();
      slot.close();
    };
  const offs = [
    commands.define(CARD, {
      title: () => cardText(lang(), "cmdCard"),
      owner: "desk",
      keywords: ["eris", "card", "chart", "table", "show", "카드", "차트", "표"],
      run: show,
      agent: CARD_TOOL,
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
    offShare?.();
    slot.close();
  };
}
