/**
 * The brain Eris thinks with, in the avatar's popover (ADR 0710; ADR 0094): a row of the menu that
 * names the brain in force, and the view it opens, the brains to choose from (endue AI, Codex,
 * Claude Code, local, echo) with the chosen one marked and its model under it (brain-model.ts),
 * then the connections the person added (ADR 0712) and "Brain settings…", which opens Settings ›
 * Brain. It left the rail, whose tiles are the computer's and the day's; `desk.eris.model` with
 * nothing named opens it here.
 */
import { productText } from "@endue-ai/ui";
import type { BrainName } from "../bridge/types";
import { brainModelRow } from "../shell/brain-model";
import type { ShellCtx } from "../shell/context";
import { type Child, h } from "../shell/dom";
import type { DeskState } from "../shell/state";

/** The brains the view offers, in its order. */
export const BRAINS: readonly BrainName[] = ["endue", "codex", "claude", "local", "echo"];

/** What the brain in force is called, and the state of its dot: on this computer, in the cloud, none. */
export function brainSaid(
  ctx: ShellCtx,
  s: DeskState,
): { label: string; dot: "success" | "info" | "warning" } {
  const b = s.brain;
  if (b.mode === "local")
    // "any": the first chat model the server holds, as the desk picks one when none is set.
    return {
      label: ctx.tr("brainLocal", { model: b.model === "any" ? ctx.tr("brainAnyModel") : b.model }),
      dot: "success",
    };
  if (b.mode === "cloud") {
    // Claude Code and Codex count no credits of the desk's: they are named instead (ADR 0109).
    // The brain that answers: one standing in for the chosen one is named (ADR 0094).
    const answering = b.answering ?? b.brain;
    const label =
      answering === "claude"
        ? ctx.tr("brainClaude")
        : answering === "codex"
          ? ctx.tr("brainCodex")
          : ctx.tr("brainCloud", { n: b.credits });
    return { label, dot: "info" };
  }
  return { label: ctx.tr("brainOffline"), dot: "warning" };
}

/** The brains to choose from, the chosen one's model, and why another answers when one does. */
export function brainChoice(ctx: ShellCtx, s: DeskState): Child[] {
  // The brain the desk chose (ADR 0094); a host that cannot say is on endue or the local one.
  const chosen = s.brain.brain ?? (s.brain.mode === "local" ? "local" : "endue");
  return [
    h("div", { class: "pop-title" }, brainSaid(ctx, s).label),
    h(
      "div",
      { class: "segmented", role: "radiogroup", "aria-label": ctx.tr("brain") },
      BRAINS.map((brain) =>
        h(
          "button",
          {
            class: `segment${chosen === brain ? " is-selected" : ""}`,
            type: "button",
            role: "radio",
            "aria-checked": String(chosen === brain),
            "data-key": `brain-${brain}`,
            onClick: async () => ctx.store.set({ brain: await ctx.bridge.brain.use(brain) }),
          },
          productText(ctx.tr(brain)),
        ),
      ),
    ),
    brainModelRow(ctx, chosen),
    connectionRow(ctx, s),
    h(
      "button",
      {
        class: "btn btn-xs btn-quiet brain-settings-link",
        type: "button",
        "data-key": "brain-settings",
        onClick: () => void ctx.runtime.commands.run("desk.brain.open"),
      },
      ctx.tr("brainSettings"),
    ),
    s.brain.mode === "local" && s.brain.fallback
      ? h("p", { class: "pop-muted brain-fallback" }, ctx.tr("brainFallback"))
      : null,
  ];
}

/** The connections as choices of the talk brain, drawn once the desk lists them; none: nothing. */
function connectionRow(ctx: ShellCtx, s: DeskState): Child {
  // Hidden until a connection is listed: an empty group would draw an empty strip.
  const row = h("div", {
    class: "segmented brain-connections",
    role: "radiogroup",
    "aria-label": ctx.tr("custom"),
    hidden: true,
  });
  const chosen = s.brain.brain === "custom" ? s.brain.connection : undefined;
  void Promise.resolve(ctx.runtime.commands.run("desk.brain.list"))
    .then((listed) => {
      const connections = (listed as { connections?: { id: string; name: string }[] } | undefined)
        ?.connections;
      row.hidden = !connections?.length;
      for (const c of connections ?? []) {
        const on = c.id === chosen;
        row.append(
          h(
            "button",
            {
              class: `segment${on ? " is-selected" : ""}`,
              type: "button",
              role: "radio",
              "aria-checked": String(on),
              "data-key": `brain-connection-${c.id}`,
              onClick: async () => {
                await ctx.runtime.commands.run("desk.brain.role", {
                  role: "talk",
                  brain: `connection:${c.id}`,
                });
                ctx.store.set({ brain: await ctx.bridge.brain.status() });
              },
            },
            c.name,
          ),
        );
      }
    })
    .catch(() => {});
  return row;
}
