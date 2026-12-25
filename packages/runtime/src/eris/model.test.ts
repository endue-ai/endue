import { describe, expect, it } from "vitest";
import type { BrainName, BrainStatus } from "../bridge/types";
import { EMPTY_DESKTOP } from "../modes/model";
import type { ShellCtx } from "../shell/context";
import { emptyState } from "../shell/state";
import { defineModelCommands, MODEL, MODELS, modelChoiceOf, modelName, useModel } from "./model";

describe("modelChoiceOf", () => {
  it("reads brains, Claude Code's aliases and local models as a person names them", () => {
    expect(modelChoiceOf("endue")).toEqual({ brain: "endue" });
    expect(modelChoiceOf("Claude Code")).toEqual({ brain: "claude" });
    expect(modelChoiceOf("Sonnet")).toEqual({ brain: "claude", model: "sonnet" });
    expect(modelChoiceOf("claude-opus-4-1")).toEqual({ brain: "claude", model: "claude-opus-4-1" });
    expect(modelChoiceOf("local:qwen2.5")).toEqual({ brain: "local", model: "qwen2.5" });
    expect(modelChoiceOf("llama3.2")).toEqual({ brain: "local", model: "llama3.2" });
    expect(modelChoiceOf("local")).toEqual({ brain: "local" });
    expect(modelChoiceOf("  ")).toBeUndefined();
  });

  it("takes the brain an agent names, with its model", () => {
    expect(modelChoiceOf("haiku", "claude")).toEqual({ brain: "claude", model: "haiku" });
    expect(modelChoiceOf("default", "claude")).toEqual({ brain: "claude", model: "" });
    expect(modelChoiceOf("", "local")).toEqual({ brain: "local" });
    expect(modelChoiceOf("", "endue")).toEqual({ brain: "endue" });
  });

  it("reads endue AI's models (ADR 0884): endue: first, or a provider's id", () => {
    expect(modelChoiceOf("endue:openai/gpt-5.5")).toEqual({
      brain: "endue",
      model: "openai/gpt-5.5",
    });
    expect(modelChoiceOf("anthropic/claude-haiku-5.5")).toEqual({
      brain: "endue",
      model: "anthropic/claude-haiku-5.5",
    });
    expect(modelChoiceOf("google/gemini-3.8-flash", "endue")).toEqual({
      brain: "endue",
      model: "google/gemini-3.8-flash",
    });
    expect(modelChoiceOf("default", "endue")).toEqual({ brain: "endue", model: "" });
    // An Ollama model under a person's own name stays local.
    expect(modelChoiceOf("someone/llama3.2")).toEqual({
      brain: "local",
      model: "someone/llama3.2",
    });
    expect(modelChoiceOf("endue AI")).toEqual({ brain: "endue" });
  });
});

/** A ctx whose bridge records what was set, as the desk's settings would. */
function fakeCtx(withModels = true) {
  const set: Array<[string, string]> = [];
  let brain: BrainName = "endue";
  const status = async (): Promise<BrainStatus> => ({ mode: "cloud", credits: 0, brain });
  const patches: unknown[] = [];
  const ctx = {
    bridge: {
      brain: {
        status,
        use: async (b: BrainName) => {
          set.push(["brain.use", b]);
          brain = b;
          return status();
        },
        ...(withModels
          ? {
              models: {
                get: async () => ({ local: "", claude: "", endue: "" }),
                set: async (b: "local" | "claude" | "endue", model: string) => {
                  set.push([b, model]);
                },
              },
            }
          : {}),
      },
    },
    store: { set: (patch: unknown) => patches.push(patch) },
  } as unknown as ShellCtx;
  return { ctx, set, patches };
}

describe("useModel", () => {
  it("sets the model first, then the brain, and shows the new status", async () => {
    const { ctx, set, patches } = fakeCtx();
    await useModel(ctx, { brain: "claude", model: "sonnet" });
    expect(set).toEqual([
      ["claude", "sonnet"],
      ["brain.use", "claude"],
    ]);
    expect(patches).toEqual([{ brain: { mode: "cloud", credits: 0, brain: "claude" } }]);
  });

  it("sets endue AI's model, and its default when none is named", async () => {
    const { ctx, set } = fakeCtx();
    await useModel(ctx, { brain: "endue", model: "anthropic/claude-haiku-5.5" });
    await useModel(ctx, { brain: "endue", model: "" });
    await useModel(ctx, { brain: "endue" });
    expect(set).toEqual([
      ["endue", "anthropic/claude-haiku-5.5"],
      ["brain.use", "endue"],
      ["endue", ""],
      ["brain.use", "endue"],
      ["brain.use", "endue"],
    ]);
  });

  it("refuses a local brain without a model, and a host that cannot set one", async () => {
    await expect(useModel(fakeCtx().ctx, { brain: "local", model: " " })).rejects.toThrow(
      "Name the local model",
    );
    await expect(useModel(fakeCtx(false).ctx, { brain: "claude", model: "opus" })).rejects.toThrow(
      "cannot change the model",
    );
  });

  it("names the model in force", () => {
    expect(modelName("claude", { local: "", claude: "sonnet", endue: "" })).toBe(
      "Claude Code (sonnet)",
    );
    expect(modelName("claude", { local: "", claude: "", endue: "" })).toBe("Claude Code");
    expect(modelName("endue", { local: "", claude: "", endue: "openai/gpt-5.5" })).toBe(
      "endue AI (openai/gpt-5.5)",
    );
    expect(modelName("endue", { local: "", claude: "", endue: "" })).toBe(
      "endue AI (anthropic/claude-sonnet-5.5)",
    );
    expect(modelName("local", { local: "qwen2.5", claude: "", endue: "" })).toBe(
      "the local brain (qwen2.5)",
    );
  });
});

describe("Use model… with nothing named", () => {
  /** The command as the palette or her "Choose a brain" button runs it: with no arguments. */
  function run(railVisible: boolean, caller?: string) {
    const base = emptyState("en");
    // Every desktop's layout, with the rail shown or hidden.
    const layouts = new Proxy(
      {},
      { get: () => ({ ...EMPTY_DESKTOP, rail: { visible: railVisible } }) },
    );
    let popover: unknown = null;
    const store = {
      get: () => ({ ...base, popover, wm: { ...base.wm, layouts } }),
      set: (patch: { popover?: unknown }) => {
        if ("popover" in patch) popover = patch.popover;
      },
    };
    const defined = new Map<string, (args: unknown, from: { caller?: string }) => unknown>();
    const { ctx } = fakeCtx();
    const desk = {
      ...ctx,
      store,
      runtime: {
        commands: {
          define: (
            id: string,
            spec: { run: (args: unknown, from: { caller?: string }) => unknown },
          ) => {
            defined.set(id, spec.run);
            return () => defined.delete(id);
          },
        },
      },
    } as unknown as ShellCtx;
    defineModelCommands(desk);
    const from = caller ? { caller } : {};
    const answer = defined.get(MODEL)?.(undefined, from) as Promise<{ said?: string }>;
    return { answer, popover: () => popover };
  }

  it("opens_the_brain_list_in_the_avatars_popover", async () => {
    const { answer, popover } = run(true);
    await expect(answer).resolves.toMatchObject({ said: "Pick the brain Eris thinks with." });
    expect(popover()).toBe("brain");
  });

  it("a_call_from_eris_or_an_app_opens_nothing_and_is_told_what_to_name", async () => {
    const { answer, popover } = run(true, "endue.eris");
    await expect(answer).rejects.toThrow("Name a model or a brain");
    expect(popover()).toBeNull();
  });

  // The brain list is the avatar's (ADR 0710), and the account bar stays with the rail hidden.
  it("opens_the_list_with_the_rail_hidden_too", async () => {
    const { answer, popover } = run(false);
    await expect(answer).resolves.toMatchObject({ said: "Pick the brain Eris thinks with." });
    expect(popover()).toBe("brain");
  });
});

describe("desk.eris.models", () => {
  /** What the command answers while the core reports `status`. */
  async function models(status: BrainStatus) {
    const defined = new Map<string, (args: unknown, from: object) => unknown>();
    const ctx = {
      bridge: {
        brain: {
          status: async () => status,
          models: { get: async () => ({ local: "", claude: "", endue: "" }) },
        },
      },
      runtime: {
        commands: {
          define: (id: string, spec: { run: (args: unknown, from: object) => unknown }) => {
            defined.set(id, spec.run);
            return () => defined.delete(id);
          },
        },
      },
    } as unknown as ShellCtx;
    defineModelCommands(ctx);
    return (await defined.get(MODELS)?.(undefined, {})) as Record<string, unknown>;
  }

  it("names the brain that answers in place of the chosen one, in the cloud or on this computer", async () => {
    await expect(
      models({ mode: "cloud", credits: 0, brain: "endue", answering: "claude" }),
    ).resolves.toMatchObject({
      brain: "endue",
      answering: "claude",
      fallback: true,
      said: "Eris thinks with endue AI (anthropic/claude-sonnet-5.5), which cannot be reached now: Claude Code answers in its place.",
    });
    await expect(
      models({ mode: "local", model: "qwen2.5", brain: "endue", fallback: true }),
    ).resolves.toMatchObject({
      brain: "endue",
      answering: "local",
      fallback: true,
      said: "Eris thinks with endue AI (anthropic/claude-sonnet-5.5), which cannot be reached now: the local brain (qwen2.5) answers in its place.",
    });
  });

  it("says only the chosen brain while it answers", async () => {
    const now = await models({ mode: "cloud", credits: 0, brain: "codex", answering: "codex" });
    expect(now).toMatchObject({ brain: "codex", fallback: false, said: "Eris thinks with Codex." });
    expect(now).not.toHaveProperty("answering");
  });
});
