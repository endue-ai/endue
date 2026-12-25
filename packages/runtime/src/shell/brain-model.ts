/**
 * The model row under the brain popover's choice (ADR 0296, ADR 0884): endue AI's model as Sonnet
 * 5.5 (its default), Haiku 5.5 or Opus 5.5, Claude Code's as Default, Opus, Sonnet or Haiku, and
 * the local brain's Ollama model as a name to type. Each runs `desk.eris.model`, which asking Eris
 * runs too; the row reads the models in force when it opens.
 */
import type { BrainName } from "../bridge/types";
import { CLAUDE_MODELS, ENDUE_MODELS, MODEL } from "../eris/model";
import type { ShellCtx } from "./context";
import { type Child, h } from "./dom";

/** `label` is the model's name; without one, the word for the program's own default. */
type Choice = { model: string; label?: string };

const CLAUDE_CHOICES: ReadonlyArray<Choice> = [
  { model: "" },
  ...CLAUDE_MODELS.map((model) => ({ model, label: model[0]?.toUpperCase() + model.slice(1) })),
];

/** "anthropic/claude-haiku-5.5" as "Haiku 5.5"; the first, endue AI's default, is its empty id. */
const ENDUE_CHOICES: ReadonlyArray<Choice> = ENDUE_MODELS.map((model, n) => {
  const [name = "", version = ""] = (model.split("/")[1] ?? model)
    .replace("claude-", "")
    .split("-");
  return {
    model: n === 0 ? "" : model,
    label: `${name[0]?.toUpperCase()}${name.slice(1)} ${version}`,
  };
});

/** The segmented row of `brain`'s `choices`, marking the one in force. */
function segments(ctx: ShellCtx, brain: "claude" | "endue", choices: ReadonlyArray<Choice>) {
  const models = ctx.bridge.brain.models;
  const buttons = choices.map(({ model, label }) =>
    h(
      "button",
      {
        class: "segment",
        type: "button",
        role: "radio",
        "aria-checked": "false",
        "data-key": `${brain}-model-${model || "default"}`,
        "data-model": model,
        onClick: () => void choose(ctx, brain, model),
      },
      label ?? ctx.tr("brainModelDefault"),
    ),
  );
  void models?.get().then((now) => {
    const set = brain === "claude" ? now.claude : (now.endue ?? "");
    for (const button of buttons) {
      const on = button.dataset.model === set;
      button.classList.toggle("is-selected", on);
      button.setAttribute("aria-checked", String(on));
    }
  });
  const label = ctx.tr("brainModelOf", { brain: brain === "claude" ? "Claude Code" : "endue AI" });
  return h(
    "div",
    { class: "segmented brain-model", role: "radiogroup", "aria-label": label },
    buttons,
  );
}

/** Run desk.eris.model and show the brain it answers with. */
async function choose(ctx: ShellCtx, brain: BrainName, model: string) {
  await ctx.runtime.commands.run(MODEL, { brain, model: model === "" ? "default" : model });
  ctx.store.set({ brain: await ctx.bridge.brain.status() });
}

/** The row for `chosen`, or nothing for a brain without a model, or a host that cannot set one. */
export function brainModelRow(ctx: ShellCtx, chosen: BrainName): Child {
  const models = ctx.bridge.brain.models;
  if (!models || (chosen !== "claude" && chosen !== "local" && chosen !== "endue")) return null;
  if (chosen === "claude") return segments(ctx, "claude", CLAUDE_CHOICES);
  if (chosen === "endue") return segments(ctx, "endue", ENDUE_CHOICES);
  const input = h("input", {
    class: "input",
    type: "text",
    "aria-label": ctx.tr("brainModelLocal"),
    placeholder: "qwen2.5",
    "data-key": "local-model",
  }) as HTMLInputElement;
  void models.get().then(({ local }) => {
    if (!input.value) input.value = local;
  });
  return h(
    "form",
    {
      class: "pop-row brain-model",
      onSubmit: (event: Event) => {
        event.preventDefault();
        if (input.value.trim()) void choose(ctx, "local", input.value.trim());
      },
    },
    input,
    h("button", { class: "btn", type: "submit" }, ctx.tr("brainModelUse")),
  );
}
