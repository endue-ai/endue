/**
 * Eris's model (ADR 0094, ADR 0296, ADR 0884): which brain she thinks with and, for endue AI, Claude
 * Code and the local brain, which model. The person picks it in the rail's brain popover, from the
 * palette ("Use model…"), or by asking her: "switch to Sonnet", "use qwen2.5 locally", "use
 * openai/gpt-5.5". Both run `desk.eris.model`, which writes the runtime's settings the core reads
 * on every turn (`brain.use`, `brain.model` for the local brain, `brain.claude-model` for Claude
 * Code, `brain.endue-model` for endue AI), so the next turn already uses the new one. `desk.eris.models` says what is in force and what she can use.
 * The work brain, a connection, only this computer and going back go to the desk.brain.* commands
 * (Settings › Brain, ADR 0712); a key is never taken in words.
 */
import type { BrainName, BrainStatus } from "../bridge/types";
import type { ShellCtx } from "../shell/context";
import { type BrainConnectionName, brainAskOf, keyIn } from "./brains";
import { erisText } from "./copy";

export const MODEL = "desk.eris.model";
export const MODELS = "desk.eris.models";

/** Claude Code's own model aliases; any other claude-* id it knows works too. */
export const CLAUDE_MODELS = ["opus", "sonnet", "haiku"] as const;
/** endue AI's model when the person names none (desk-core's DEFAULT_ENDUE_MODEL, ADR 0884). */
export const ENDUE_DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";
/** endue AI's models the popover offers; any other id its model API lists works too. */
export const ENDUE_MODELS = [
  "anthropic/claude-sonnet-5.5",
  "anthropic/claude-haiku-5.5",
  "anthropic/claude-opus-5.5",
] as const;
/** The providers whose `provider/model` ids name endue AI's models rather than Ollama's. */
const ENDUE_PROVIDERS = new Set([
  "anthropic",
  "openai",
  "google",
  "moonshotai",
  "x-ai",
  "deepseek",
  "qwen",
  "meta-llama",
  "mistralai",
  "z-ai",
]);
const BRAINS: readonly BrainName[] = ["endue", "claude", "local", "echo"];

export interface ModelChoice {
  brain: BrainName;
  /**
   * endue AI's, Claude Code's or the local brain's model; none keeps the one set, and an empty one
   * is endue AI's or Claude Code's own default.
   */
  model?: string;
}

/** Whether `text` is an id of endue AI's models: `anthropic/claude-sonnet-5.5`, `openai/gpt-5.5`. */
const enduesModel = (text: string) => ENDUE_PROVIDERS.has(text.split("/")[0]?.toLowerCase() ?? "");

const clean = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * What a person or an agent names, as a brain and model: "endue", "echo", "claude" or "claude
 * code", "opus" / "sonnet" / "haiku" / "claude-…" (Claude Code), "local" (the local brain as set),
 * "local:qwen2.5" or "claude:sonnet", and any other name as a local (Ollama) model. Undefined for
 * nothing named.
 */
export function modelChoiceOf(named: string, brain?: string): ModelChoice | undefined {
  const text = named.trim();
  const said = clean(text);
  const asked = brain ? clean(brain) : undefined;
  if (asked && (BRAINS as readonly string[]).includes(asked)) {
    const b = asked as BrainName;
    if (b === "echo" || said === "") return { brain: b };
    if ((b === "claude" || b === "endue") && said === "default") return { brain: b, model: "" };
    return { brain: b, model: text };
  }
  if (said === "") return undefined;
  if (said === "endue" || said === "endue ai") return { brain: "endue" };
  const endue = /^endue:\s*(.+)$/i.exec(text);
  if (endue?.[1]) return { brain: "endue", model: endue[1].trim() };
  if (text.includes("/") && enduesModel(text)) return { brain: "endue", model: text };
  if (said === "echo") return { brain: "echo" };
  if (said === "claude" || said === "claude code") return { brain: "claude" };
  if (said === "local" || said === "ollama") return { brain: "local" };
  const prefixed = /^(claude|local|ollama):\s*(.+)$/i.exec(text);
  if (prefixed?.[1] && prefixed[2]) {
    const b = prefixed[1].toLowerCase() === "claude" ? "claude" : "local";
    return { brain: b, model: prefixed[2].trim() };
  }
  if ((CLAUDE_MODELS as readonly string[]).includes(said) || said.startsWith("claude-"))
    return { brain: "claude", model: said };
  return { brain: "local", model: text };
}

/** The brain and models in force, as Eris and the popover read them. */
export interface ModelsInForce {
  brain: BrainName;
  local: string;
  claude: string;
  /** endue AI's model as set; empty: its default. */
  endue: string;
  /** Another brain answers in place of the chosen one, which cannot be reached now. */
  fallback: boolean;
  /** The brain that answers now, when it is not the chosen one. */
  answering?: BrainName;
}

/** The brain a status names; a host that cannot say is on endue or the local one. */
export const brainOf = (status: BrainStatus): BrainName =>
  status.brain ?? (status.mode === "local" ? "local" : "endue");

async function inForce(ctx: ShellCtx): Promise<ModelsInForce> {
  const status = await ctx.bridge.brain.status();
  const models = (await ctx.bridge.brain.models?.get()) ?? { local: "", claude: "", endue: "" };
  const brain = brainOf(status);
  // A stand-in in the cloud (Codex, Claude Code) names itself; the local brain marks fallback.
  const answering =
    status.mode === "cloud" && status.answering && status.answering !== brain
      ? status.answering
      : status.mode === "local" && status.fallback === true && brain !== "local"
        ? "local"
        : undefined;
  return {
    brain,
    local: models.local || (status.mode === "local" ? status.model : ""),
    claude: models.claude,
    endue: models.endue ?? "",
    fallback: answering !== undefined,
    ...(answering ? { answering } : {}),
  };
}

/** What Eris says of the brain in force, and of the one answering in its place. */
export function inForceSaid(now: ModelsInForce): string {
  const chosen = modelName(now.brain, now);
  if (!now.answering) return `Eris thinks with ${chosen}.`;
  return `Eris thinks with ${chosen}, which cannot be reached now: ${modelName(now.answering, now)} answers in its place.`;
}

/** Switch Eris to `choice`: the model first, so the brain's next turn starts on it. */
export async function useModel(ctx: ShellCtx, choice: ModelChoice): Promise<BrainStatus> {
  const { brain } = ctx.bridge;
  const named = choice.brain;
  if (
    choice.model !== undefined &&
    (named === "local" || named === "claude" || named === "endue")
  ) {
    if (!brain.models) throw new Error("This desk cannot change the model.");
    if (named === "local" && choice.model.trim() === "")
      throw new Error("Name the local model, for example qwen2.5.");
    await brain.models.set(named, choice.model.trim());
  }
  const status = await brain.use(choice.brain);
  ctx.store.set({ brain: status });
  return status;
}

const NAMES: Record<BrainName, string> = {
  endue: "endue AI",
  claude: "Claude Code",
  codex: "Codex",
  local: "the local brain",
  echo: "the echo brain",
  custom: "a connection",
};

/** "Claude Code (sonnet)", "the local brain (qwen2.5)", "endue AI (anthropic/claude-sonnet-5.5)". */
export function modelName(
  brain: BrainName,
  models: { local: string; claude: string; endue?: string },
): string {
  const model =
    brain === "local"
      ? models.local
      : brain === "claude"
        ? models.claude
        : brain === "endue"
          ? models.endue || ENDUE_DEFAULT_MODEL
          : "";
  return model ? `${NAMES[brain]} (${model})` : NAMES[brain];
}

export function defineModelCommands(ctx: ShellCtx): () => void {
  const { commands } = ctx.runtime;
  if (!commands) return () => {};
  const offs = [
    commands.define(MODEL, {
      title: () => erisText(ctx.store.get().lang, "modelCommand.use"),
      keywords: ["model", "brain", "eris", "claude", "opus", "sonnet", "haiku", "ollama", "모델"],
      owner: "desk",
      run: async (args, from) => {
        const { model, brain } = (args ?? {}) as { model?: unknown; brain?: unknown };
        if (typeof model === "string" && keyIn(model)) {
          void ctx.runtime.commands.run("desk.brain.open");
          throw new Error("A key never goes in words: Settings › Brain is open for it.");
        }
        const asked = await brainAsk(ctx, typeof model === "string" ? model : "", brain);
        if (asked) return asked;
        const choice = modelChoiceOf(
          typeof model === "string" ? model : "",
          typeof brain === "string" ? brain : undefined,
        );
        if (!choice) {
          // Nothing named by the person (the palette, her "Choose a brain" button): the brain
          // list opens in the avatar's popover, where they pick one (ADR 0710). A call from Eris or
          // an app is told what can be named; no list opens without the person asking.
          if (!from?.caller) {
            ctx.store.set({ popover: "brain" });
            return { ...(await inForce(ctx)), said: "Pick the brain Eris thinks with." };
          }
          throw new Error("Name a model or a brain: sonnet, endue, local:qwen2.5.");
        }
        await useModel(ctx, choice);
        const now = await inForce(ctx);
        return { ...now, said: `Eris now thinks with ${modelName(now.brain, now)}.` };
      },
      agent: {
        description:
          "Change the model you (Eris) think with, when the person asks for another model or brain. brain: endue (endue AI), codex (the person's Codex), claude (the person's Claude Code), local (Ollama on this computer) or echo; a connection the person added goes by its name (desk.brain.list), and the work brain, only this computer and going back by desk.brain.role, desk.brain.local-only and desk.brain.back. Never pass a key. model: for endue an id of endue AI's models (anthropic/claude-sonnet-5.5, openai/gpt-5.5), or default for its own; for claude an alias (opus, sonnet, haiku) or a claude-* id, or default for Claude Code's own; for local the Ollama model (qwen2.5, llama3.2). Or give model alone as the person said it (sonnet, local:qwen2.5). The next turn uses it; tell the person which one is in force.",
        args: {
          type: "object",
          properties: {
            brain: { type: "string", enum: [...BRAINS] },
            model: { type: "string", description: "The model, or what the person called it." },
          },
          additionalProperties: false,
        },
      },
    }),
    commands.define(MODELS, {
      title: () => erisText(ctx.store.get().lang, "modelCommand.which"),
      keywords: ["model", "brain", "eris", "모델"],
      owner: "desk",
      run: async () => {
        const now = await inForce(ctx);
        return {
          ...now,
          brains: BRAINS,
          claudeModels: CLAUDE_MODELS,
          endueModels: ENDUE_MODELS,
          said: inForceSaid(now),
        };
      },
      agent: {
        description:
          "Which brain and model you (Eris) think with now, and the ones you can switch to with desk.eris.model. When the chosen brain cannot be reached, answering names the brain that answers in its place.",
        readOnly: true,
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/**
 * What a named model asks of her brains beyond the talk brain's model (ADR 0712): the work brain,
 * a connection, only this computer, or the previous setting back; done through desk.brain.*.
 * Undefined leaves the line to the model choice above.
 */
async function brainAsk(ctx: ShellCtx, named: string, brain: unknown) {
  if (!named.trim() || (brain !== undefined && brain !== "custom")) return undefined;
  const run = (command: string, args?: unknown) => ctx.runtime.commands.run(command, args);
  const listed = (await Promise.resolve(run("desk.brain.list")).catch(() => undefined)) as
    | { connections?: BrainConnectionName[] }
    | undefined;
  const ask = brainAskOf(named, listed?.connections ?? []);
  if (!ask || ask.kind === "key") return undefined;
  if (ask.kind === "back") return run("desk.brain.back");
  if (ask.kind === "local-only") return run("desk.brain.local-only", { on: ask.on });
  if (ask.role === "talk" && !ask.brain.startsWith("connection:")) return undefined;
  const set = await run("desk.brain.role", { role: ask.role, brain: ask.brain });
  ctx.store.set({ brain: await ctx.bridge.brain.status() });
  return set;
}
