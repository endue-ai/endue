/** The baton between Eris's delegated tasks (CX-03, ADR 0762): built when a local task's
 * prerequisites end, kept on its row, held for the person's yes while `desk.eris.baton-hold` is on,
 * and `desk.eris.baton`, her tool that adds the person's line to a task's baton before it starts. */
import type { ShellCtx } from "../shell/context";
import { asksFor } from "./asks";
import { ADDED_MAX, addedLine, BATON_HOLD, batonOf, batonText } from "./baton";
import { erisText } from "./copy";
import { bad, fields, type Helper, type Waiting } from "./delegation-tasks";

export const BATON_TOOL = "desk.eris.baton";
const ERIS = "agent:eris";

export interface Batons {
  /**
   * The baton `row` starts with, from its ended prerequisites `given`: kept on its row; while the
   * hold is on, asked about first. Undefined when the person said no or `release` was called.
   */
  pass(
    row: Helper,
    given: readonly Helper[],
    held: { release?: () => void },
  ): Promise<string | undefined>;
  off(): void;
}

export function defineBatons(
  ctx: ShellCtx,
  update: (id: string, patch: Partial<Helper>) => void,
  wait: (id: string, waiting?: Waiting) => void,
): Batons {
  const { store } = ctx;
  const tr = (key: Parameters<typeof erisText>[1], params?: Record<string, string>) =>
    erisText(store.get().lang, key, params);
  const added = (id: string) => store.get().helpers.find((r) => r.id === id)?.added ?? [];
  const off = ctx.runtime.commands.define(BATON_TOOL, {
    title: () => tr("helpers.baton"),
    owner: "desk",
    agent: {
      description:
        "Add the person's line to the baton of one of your delegated tasks that has not started yet (the id its receipt gave): what the earlier agents did reaches it with this line. Use it when the person adds to work that waits for another task, or answers a baton you said is ready.",
      args: {
        type: "object",
        properties: {
          id: { type: "string", minLength: 1 },
          line: { type: "string", minLength: 1, maxLength: 300 },
        },
        required: ["id", "line"],
        additionalProperties: false,
      },
    },
    run: (input, from) => {
      if (from.caller && from.caller !== ERIS && from.caller !== "palette")
        throw bad("Only Eris and the person may add to a baton.");
      const { id, line } = fields(input);
      const row = store.get().helpers.find((r) => r.id === id);
      if (!row) throw bad(`No task ${String(id)}. Read desk.eris.helpers for the ids.`);
      if (row.state !== "queued") throw bad(`Task ${row.id} has already started.`);
      const said = addedLine(line);
      if (!said) throw bad("Give the line to add.");
      const lines = [...(row.added ?? []), said];
      if (lines.length > ADDED_MAX) throw bad(`A baton takes ${ADDED_MAX} added lines at most.`);
      update(row.id, { added: lines });
      return { id: row.id, added: lines };
    },
  });
  const hold = (row: Helper, from: string, held: { release?: () => void }) =>
    new Promise<boolean>((done) => {
      const id = `held:baton:${row.id}`;
      const asks = asksFor(store);
      // However it is answered, the question goes.
      const end = (pass: boolean) => {
        held.release = undefined;
        asks.drop(id);
        wait(row.id);
        done(pass);
      };
      held.release = () => end(false);
      // Its row says it waits for the person's yes (JN-04).
      wait(row.id, "baton");
      asks.add({
        id,
        kind: "held",
        line: tr("helpers.batonReady", { name: row.name, from }),
        tier: 2,
        yes: () => end(true),
        no: () => end(false),
      });
    });
  return {
    async pass(row, given, held) {
      const batons = await Promise.all(given.map((dep) => batonOf(dep, ctx.bridge?.localAgents)));
      update(row.id, { baton: batonText(batons, added(row.id)) });
      const on = ctx.runtime.settings.get<unknown>(BATON_HOLD, false) === true;
      if (on && !(await hold(row, [...new Set(given.map((d) => d.name))].join(", "), held)))
        return undefined;
      // Lines added while it waited go along.
      const text = batonText(batons, added(row.id));
      update(row.id, { baton: text });
      return text;
    },
    off,
  };
}
