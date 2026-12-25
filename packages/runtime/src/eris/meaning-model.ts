/**
 * The model Eris finds what she remembers by its meaning with (ADR 0994). The desk takes it on its
 * own (ADR 0882, `kept-model.ts`), but only once it is of use: when she remembers more facts than a
 * turn carries whatever its line says, or more than a few days' turns. It looks at start and after
 * each thing she keeps, until the model is here or the person said no. The core brings it into
 * memory and reads with it by itself. Settings drives it through `desk.eris.meaning`.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { erisText } from "./copy";
import { inUse, type KeptModelStatus, mountKeptModel } from "./kept-model";

/** The command Settings runs with `{ action }`, answered with the model's status after it. */
export const MEANING_COMMAND = "desk.eris.meaning";
/** With more facts than this the desk takes it: a turn carries so many whatever its line says. */
export const FACTS = 8;
/** Or with more turns than this: a turn carries the newest three, and few are not worth 137 MB. */
export const TURNS = 30;
/** The entries it looks through for them: what the desk did with no model (ADR 0995) is none of them. */
const LOOKED_AT = 500;
const READ = { permission: "memory:read" } as const;

type Ctx = Pick<ShellCtx, "bridge" | "runtime" | "store" | "started">;

export function mountMeaningModel(ctx: Ctx, core: Pick<BridgeClient, "call" | "onEvent">) {
  const model = ctx.bridge.meaningModel;
  if (!model) return () => {};
  let last: KeptModelStatus | null = null;
  const kept = mountKeptModel(ctx, {
    model,
    command: MEANING_COMMAND,
    title: () => erisText(ctx.store.get().lang, "meaning.title"),
    keywords: ["eris", "memory", "meaning", "search", "에리스", "기억", "뜻"],
    seen: (status) => {
      last = status;
    },
  });
  const more = async (kind: "fact" | "episode", than: number) => {
    const { entries } = await core.call("memory.list", { kind, limit: LOOKED_AT, scope: READ });
    return entries.filter((entry) => entry.by !== "desk").length > than;
  };
  let enough = false;
  let looking = false;
  const look = async () => {
    const refused = last && !last.local && !last.undecided;
    if (looking || refused || inUse(last)) return;
    looking = true;
    try {
      enough ||= (await more("fact", FACTS)) || (await more("episode", TURNS));
      if (enough) kept.keep();
    } catch {
      // Memory did not answer: the next thing she keeps looks again.
    } finally {
      looking = false;
    }
  };
  void Promise.resolve(ctx.started).then(look, look);
  const off = core.onEvent((event) => {
    if (event.event === "memory.changed") void look();
  });
  return () => {
    off();
    kept.stop();
  };
}
