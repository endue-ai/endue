/**
 * Erasing what Eris keeps (ADR 0667): each store through its own forget, and all of them only
 * after Eris asks and the person answers with the number she shows (a tier 3 question, ADR 0621).
 * A shell store a running module holds in memory is set to null and not written again until the
 * desk restarts (`written.ts`); forgetting her name turns Listening off until she learns it again,
 * and forgetting the person's voice turns the voice check off (ADR 0613).
 */
import { asksFor } from "../eris/asks";
import { eraseMetrics } from "../metrics/count";
import type { Store } from "../shell/state";
import { keepsText } from "./copy";
import type { KeepsCore, KeepsCtx } from "./read";
import { KEEPS, type Keep } from "./registry";
import { eraseKey } from "./written";

export type EraseCtx = KeepsCtx & { store: Store; eris: { say(text: string): void } };

/** The question that erases everything, in the desk's queue of her questions. */
export const ERASE_ALL = "keeps:erase-all";

const WRITE = { permission: "memory:write" } as const;
const CONVERSE = { permission: "brain:converse" } as const;
const PAGES = 40;

async function conversations(core: KeepsCore): Promise<void> {
  const ids: string[] = [];
  let offset = 0;
  for (let page = 0; page < PAGES; page++) {
    const found = await core.call("brain.conversations.list", {
      limit: 200,
      scope: CONVERSE,
      ...(offset ? { offset } : {}),
    });
    ids.push(...found.conversations.map((c) => c.conversationId));
    if (found.next === undefined) break;
    offset = found.next;
  }
  // The one she goes on in may refuse; the rest still go.
  await Promise.allSettled(
    ids.map((conversationId) =>
      core.call("brain.conversations.delete", { conversationId, scope: CONVERSE }),
    ),
  );
}

async function phones(core: KeepsCore): Promise<void> {
  const { status } = await core.call("phone.status", {});
  for (const device of status.devices) await core.call("phone.unpair", { deviceId: device.id });
}

/** Erase one store. */
export async function eraseKeep(ctx: EraseCtx, core: KeepsCore, keep: Keep): Promise<void> {
  const where = keep.where;
  switch (where.kind) {
    case "memory":
      await core.call("memory.forget", { all: true, kind: where.memory, scope: WRITE });
      break;
    case "lessons":
      await core.call("memory.lessons.forget", { all: true, scope: WRITE });
      break;
    case "conversations":
      await conversations(core);
      break;
    case "delegations":
      await core.call("brain.delegations.clear", { scope: CONVERSE });
      break;
    case "phones":
      await phones(core);
      break;
    case "messenger":
      await core.call("messenger.disconnect", {});
      break;
    case "friends":
      await core.call("friends.turnOff", { forget: true });
      break;
    case "timing":
      await core.call("attention.forget", {});
      break;
    case "seen":
      await core.call("seen.forget", { all: true });
      break;
    case "wake":
      await ctx.bridge.audio?.wake?.forget();
      ctx.store.set({ listening: false });
      break;
    case "voice":
      await ctx.bridge.audio?.speaker?.forget();
      break;
    case "setting":
      await ctx.runtime.settings.set(where.key, []);
      break;
    case "metrics":
      await eraseMetrics(ctx);
      return;
    case "shell":
      break;
  }
  for (const key of keep.keys ?? []) await eraseKey(ctx.bridge.storage, key);
}

/** Erase every store, each on its own; answers the ones that could not be erased. */
export async function eraseAll(ctx: EraseCtx, core: KeepsCore): Promise<Keep["id"][]> {
  const failed: Keep["id"][] = [];
  for (const keep of KEEPS) await eraseKeep(ctx, core, keep).catch(() => failed.push(keep.id));
  return failed;
}

/** Eris asks before everything goes; the number she shows, said or typed, erases it. */
export function askEraseAll(ctx: EraseCtx, core: KeepsCore): void {
  const lang = ctx.store.get().lang;
  asksFor(ctx.store).add({
    id: ERASE_ALL,
    kind: "approval",
    line: keepsText(lang, "ask.all"),
    tier: 3,
    urgent: true,
    yes: async () => {
      const failed = await eraseAll(ctx, core);
      ctx.eris.say(keepsText(lang, failed.length ? "erased.some" : "erased.all"));
    },
    no: () => {},
  });
}

/** Whether the question that erases everything waits, and its number once she asked it. */
export function askingAll(store: Store): { waiting: boolean; code?: number } {
  const asks = asksFor(store);
  const front = asks.asked();
  const code = front?.ask.id === ERASE_ALL ? front.code : undefined;
  return { waiting: asks.has(ERASE_ALL), ...(code ? { code } : {}) };
}
