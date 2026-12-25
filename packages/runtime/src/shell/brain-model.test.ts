// @vitest-environment jsdom
// The brain popover's model row (ADR 0296, ADR 0884): endue AI's models as segments, its default
// first, marking the one in force; a pick runs desk.eris.model with endue AI and that model.
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODEL } from "../eris/model";
import { brainModelRow } from "./brain-model";
import type { ShellCtx } from "./context";
import { type CopyKey, type Lang, t } from "./copy";

afterEach(() => {
  document.body.replaceChildren();
});

function ctx(endue: string, lang: Lang = "en") {
  const run = vi.fn(async () => ({}));
  const shell = {
    tr: (key: CopyKey, vars?: Record<string, string>) => t(lang, key, vars),
    runtime: { commands: { run } },
    bridge: {
      brain: {
        status: async () => ({ mode: "cloud", brain: "endue" }),
        models: { get: async () => ({ local: "", claude: "", endue }), set: vi.fn() },
      },
    },
    store: { set: vi.fn() },
  } as unknown as ShellCtx;
  return { shell, run };
}

describe("the brain popover's model row in the desk's language", () => {
  it("names the program's default, the local model's field and its button there", () => {
    const { shell } = ctx("", "ko");
    const claude = brainModelRow(shell, "claude") as HTMLElement;
    expect(claude.getAttribute("aria-label")).toBe("Claude Code 모델");
    expect([...claude.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "기본",
      "Opus",
      "Sonnet",
      "Haiku",
    ]);
    const local = brainModelRow(shell, "local") as HTMLElement;
    expect(local.querySelector("input")?.getAttribute("aria-label")).toBe("로컬 모델");
    expect(local.querySelector("button")?.textContent).toBe("사용");
  });
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the brain popover's model row for endue AI", () => {
  it("offers its models with its default first, and marks the one in force", async () => {
    const { shell } = ctx("anthropic/claude-haiku-5.5");
    const row = brainModelRow(shell, "endue") as HTMLElement;
    document.body.append(row);
    await flush();
    const buttons = [...row.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Sonnet 5.5", "Haiku 5.5", "Opus 5.5"]);
    expect(row.getAttribute("aria-label")).toBe("endue AI model");
    const checked = buttons.filter((b) => b.getAttribute("aria-checked") === "true");
    expect(checked.map((b) => b.textContent)).toEqual(["Haiku 5.5"]);
  });

  it("marks its default when none is set, and a pick runs desk.eris.model", async () => {
    const { shell, run } = ctx("");
    const row = brainModelRow(shell, "endue") as HTMLElement;
    document.body.append(row);
    await flush();
    const [sonnet, , opus] = [...row.querySelectorAll<HTMLButtonElement>("button")];
    expect(sonnet?.getAttribute("aria-checked")).toBe("true");
    opus?.click();
    sonnet?.click();
    await flush();
    expect(run.mock.calls).toEqual([
      [MODEL, { brain: "endue", model: "anthropic/claude-opus-5.5" }],
      [MODEL, { brain: "endue", model: "default" }],
    ]);
  });
});
