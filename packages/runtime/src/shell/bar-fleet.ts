/**
 * Fleet on the agent bar, first in it (ADR 0542): a control that opens Fleet's board
 * (desk.fleet.open) and carries how many runs need the person, Needs you's total, while it is above
 * zero. Fleet counts, with the same rules its board draws: its page hears each change of a run and
 * runs desk.bar.fleet with its desk.fleet.attention answer whenever the count changes, so the
 * number follows the run within a frame. The bar asks desk.fleet.attention itself when Fleet's
 * commands register, and again at the answer's `changesAt`, when the clock alone changes the count.
 * While Fleet is off, its commands are not registered and the control is hidden.
 */
import { withTip } from "./bar-tip";
import type { ShellCtx } from "./context";
import { h } from "./dom";
import { icon } from "./icons";
import type { DeskState } from "./state";

export const FLEET_OPEN = "desk.fleet.open";
export const FLEET_ATTENTION = "desk.fleet.attention";
/** The bar's command that hears Fleet's count. */
export const BAR_FLEET = "desk.bar.fleet";

/** The total of a desk.fleet.attention answer and when it changes next, or null for no answer. */
export function countOf(answer: unknown): { total: number; changesAt?: number } | null {
  if (typeof answer !== "object" || answer === null) return null;
  const { total, changesAt } = answer as { total?: unknown; changesAt?: unknown };
  if (typeof total !== "number" || !Number.isInteger(total) || total < 0) return null;
  const at = typeof changesAt === "string" ? Date.parse(changesAt) : Number.NaN;
  return Number.isNaN(at) ? { total } : { total, changesAt: at };
}

/** Keep `fleet` in the store: whether Fleet is on, and its count. */
export function watchFleet(ctx: ShellCtx): () => void {
  const commands = ctx.runtime.commands;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const take = (answer: unknown) => {
    const count = countOf(answer);
    if (!count || !ctx.store.get().fleet.on) return;
    stop();
    if (count.changesAt !== undefined)
      timer = setTimeout(ask, Math.max(0, count.changesAt - ctx.wall()));
    if (ctx.store.get().fleet.total !== count.total)
      ctx.store.set({ fleet: { on: true, total: count.total } });
  };
  function ask() {
    commands.run(FLEET_ATTENTION).then(take, () => {});
  }
  const sync = () => {
    const on = commands.has(FLEET_OPEN);
    if (on === ctx.store.get().fleet.on) return;
    stop();
    ctx.store.set({ fleet: { on, total: 0 } });
    if (on) ask();
  };
  const offDefine = commands.define(BAR_FLEET, {
    title: () => ctx.tr("fleetCount"),
    owner: "desk",
    argsSchema: {
      type: "object",
      properties: {
        waiting: { type: "integer", minimum: 0 },
        failed: { type: "integer", minimum: 0 },
        quiet: { type: "integer", minimum: 0 },
        unseen: { type: "integer", minimum: 0 },
        total: { type: "integer", minimum: 0 },
        changesAt: { type: "string" },
      },
    },
    // Fleet's count; with none (the palette), the bar asks Fleet again.
    run: (args) => {
      if (countOf(args)) take(args);
      else if (ctx.store.get().fleet.on) ask();
      return { total: ctx.store.get().fleet.total };
    },
  });
  sync();
  const offChange = commands.onChange(sync);
  return () => {
    stop();
    offChange();
    offDefine();
  };
}

/** The control: Fleet's mark, with the number while runs need the person. */
export function fleetControl(ctx: ShellCtx, s: Pick<DeskState, "fleet">): HTMLButtonElement {
  const { total } = s.fleet;
  const label = total > 0 ? ctx.tr("fleetNeeds", { n: total }) : ctx.tr("fleet");
  const button = h(
    "button",
    {
      class: `icon-button bar-fleet${total > 0 ? " has-count" : ""}`,
      type: "button",
      "data-key": "fleet",
      "aria-label": label,
      onClick: () => void ctx.runtime.commands.run(FLEET_OPEN).catch(() => {}),
    },
    icon("tasks", 18),
    total > 0
      ? h(
          "span",
          { class: "badge bar-fleet-count", "aria-hidden": "true" },
          total > 99 ? "99+" : total,
        )
      : null,
  );
  return withTip(button, () => [label]);
}
